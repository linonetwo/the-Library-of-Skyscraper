//! Settled points, not proposed actions. Only the private report expands the
//! bounded tail with season/team IDs; phase totals survive eviction.
use super::{
    hex::Hex,
    schedule::{Phase, Season},
    sight::Kind,
    world::Team,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::VecDeque;

#[cfg(test)]
mod tests;

const TAIL: usize = 16;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Reason {
    Delivery,
    Defeat,
    ControlIncome,
    CatalogIncome,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct ScoreEvent {
    pub tick: u64,
    pub reason: Reason,
    pub amount: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Source {
    ResourceEfficiency,
    Combat,
    Control,
    Catalog,
}

impl ScoreEvent {
    pub fn source(&self) -> Source {
        match self.reason {
            Reason::Delivery => Source::ResourceEfficiency,
            Reason::Defeat => Source::Combat,
            Reason::ControlIncome => Source::Control,
            Reason::CatalogIncome => Source::Catalog,
        }
    }
}

#[derive(Default, Debug, Serialize, Deserialize)]
struct Points {
    resource_efficiency: u32,
    combat: u32,
    control: u32,
    catalog: u32,
}

#[derive(Default, Debug, Serialize, Deserialize)]
pub(super) struct Ledger {
    since: Option<u64>,
    prior_score: u32,
    prior_combat: u32,
    phases: [Points; 3],
    dropped: u64,
    events: VecDeque<ScoreEvent>,
}

impl Ledger {
    pub fn new(tick: u64) -> Self {
        Self {
            since: Some(tick),
            ..Self::default()
        }
    }

    /// Ordered, stable team-local sequence numbers even after eviction/reload.
    pub fn recent(&self) -> impl Iterator<Item = (u64, &ScoreEvent)> {
        self.events
            .iter()
            .enumerate()
            .map(|(i, event)| (self.dropped + i as u64 + 1, event))
    }

    fn totals(&self) -> Points {
        let mut sum = Points::default();
        for p in &self.phases {
            sum.resource_efficiency += p.resource_efficiency;
            sum.combat += p.combat;
            sum.control += p.control;
            sum.catalog += p.catalog;
        }
        sum
    }
}

impl Team {
    pub(super) fn resume_scoring(&mut self, tick: u64) {
        if self.ledger.since.is_none() {
            self.ledger.since = Some(tick);
            self.ledger.prior_score = self.player.score;
            // Legacy control already includes the old shelf and core awards.
            self.ledger.prior_combat = self
                .player
                .score
                .saturating_sub(self.report.delivered)
                .saturating_sub(self.report.control_score);
        }
    }

    pub(super) fn award(
        &mut self,
        season: &Season,
        tick: u64,
        reason: Reason,
        amount: u32,
        entity: Option<String>,
    ) {
        if amount == 0 {
            return;
        }
        let index = match season.phase(tick) {
            Phase::Opening => 0,
            Phase::Expansion => 1,
            Phase::Conflict => 2,
            Phase::Settled => return,
        };
        self.resume_scoring(tick);
        let event = ScoreEvent {
            tick,
            reason,
            amount,
            entity,
        };
        let points = &mut self.ledger.phases[index];
        match event.source() {
            Source::ResourceEfficiency => {
                points.resource_efficiency += amount;
                self.report.delivered += amount;
            }
            Source::Combat => {
                points.combat += amount;
                self.report.defeats += 1;
            }
            Source::Control => {
                points.control += amount;
                self.report.control_score += amount;
            }
            Source::Catalog => {
                points.catalog += amount;
                self.report.control_score += amount;
            }
        }
        self.player.score += amount;
        if self.ledger.events.len() == TAIL {
            self.ledger.events.pop_front();
            self.ledger.dropped += 1;
        }
        self.ledger.events.push_back(event);
    }

    pub(super) fn score_report(&self, season: &Season) -> (Value, Value) {
        let ledger = &self.ledger;
        let totals = ledger.totals();
        let [opening, expansion, conflict] = &ledger.phases;
        let events: Vec<_> = ledger
            .recent()
            .map(|(seq, event)| {
                let mut item = json!({
                    "eventId": format!("{}:{}:{seq}", season.id, self.player.id),
                    "tick": event.tick, "phase": season.phase(event.tick),
                    "playerId": self.player.id, "amount": event.amount,
                    "source": event.source(), "reason": event.reason,
                });
                if let Some(id) = &event.entity {
                    item["entityId"] = json!(id);
                }
                item
            })
            .collect();
        let breakdown = json!({
            "deliveries": self.report.delivered, "control": self.report.control_score,
            "combat": ledger.prior_combat + totals.combat,
        });
        let detail = json!({
            "trackedFromTick": ledger.since, "priorScore": ledger.prior_score,
            "bySource": totals, "byPhase": { "opening": opening, "expansion": expansion, "conflict": conflict },
            "droppedEvents": ledger.dropped, "events": events,
        });
        (breakdown, detail)
    }
}

/// Keep one aggregate per team and source, not a row per controlled site.
/// Only name a room if it alone earned the entire amount.
#[derive(Default)]
struct Income {
    points: u32,
    room: Option<Hex>,
}

#[derive(Default)]
pub(super) struct SiteIncome {
    control: Income,
    catalog: Income,
}

impl SiteIncome {
    pub fn add(&mut self, kind: Kind, room: Hex, amount: u32) {
        if amount == 0 {
            return;
        }
        let item = match kind {
            Kind::Shelf | Kind::Core => &mut self.catalog,
            _ => &mut self.control,
        };
        if item.points == 0 {
            item.room = Some(room);
        } else if item.room != Some(room) {
            item.room = None;
        }
        item.points += amount;
    }

    pub fn settle(self, team: &mut Team, season: &Season, tick: u64) {
        for (reason, item) in [
            (Reason::ControlIncome, self.control),
            (Reason::CatalogIncome, self.catalog),
        ] {
            team.award(
                season,
                tick,
                reason,
                item.points,
                item.room.map(String::from),
            );
        }
    }
}
