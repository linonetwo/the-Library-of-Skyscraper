//! Settled points, not proposed actions. Only the private report expands the
//! bounded tail with season/team IDs; phase totals survive eviction.
use super::{
    hex::Hex,
    objectives::{Id, Rule},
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
    ObjectiveCompleted,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct ScoreEvent {
    pub tick: u64,
    pub reason: Reason,
    pub amount: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity: Option<String>,
    // Part of `amount`, never extra points. Old aggregate rows had no split.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub core_amount: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    objective_id: Option<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Source {
    ResourceEfficiency,
    Combat,
    Control,
    Catalog,
    Objective,
}

impl ScoreEvent {
    pub fn source(&self) -> Source {
        match self.reason {
            Reason::Delivery => Source::ResourceEfficiency,
            Reason::Defeat => Source::Combat,
            Reason::ControlIncome => Source::Control,
            Reason::CatalogIncome => Source::Catalog,
            Reason::ObjectiveCompleted => Source::Objective,
        }
    }
}

#[derive(Default, Debug, Serialize, Deserialize)]
struct Points {
    resource_efficiency: u32,
    combat: u32,
    control: u32,
    catalog: u32,
    #[serde(default)]
    objective: u32,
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
            sum.objective += p.objective;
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
        self.settle_score(
            season,
            ScoreEvent {
                tick,
                reason,
                amount,
                entity,
                core_amount: None,
                objective_id: None,
            },
        );
    }

    fn settle_score(&mut self, season: &Season, event: ScoreEvent) {
        if event.amount == 0 {
            return;
        }
        let tick = event.tick;
        let index = match season.phase(tick) {
            Phase::Opening => 0,
            Phase::Expansion => 1,
            Phase::Conflict => 2,
            Phase::Settled => return,
        };
        self.resume_scoring(tick);
        let reward = season
            .objective_rules
            .and_then(|rules| self.objectives[index].advance(rules, index, &event));
        self.post_score(index, event);
        if let Some(rule) = reward {
            objective(self, index, tick, rule);
        }
    }

    fn post_score(&mut self, index: usize, event: ScoreEvent) -> u64 {
        let amount = event.amount;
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
            Source::Objective => points.objective += amount,
        }
        self.player.score += amount;
        if self.ledger.events.len() == TAIL {
            self.ledger.events.pop_front();
            self.ledger.dropped += 1;
        }
        self.ledger.events.push_back(event);
        self.ledger.dropped + self.ledger.events.len() as u64
    }

    pub(super) fn score_event_id(&self, season: &Season, seq: u64) -> String {
        format!("{}:{}:{seq}", season.id, self.player.id)
    }

    pub(super) fn score_report(&self, season: &Season) -> (Value, Value) {
        let ledger = &self.ledger;
        let totals = ledger.totals();
        let [opening, expansion, conflict] = &ledger.phases;
        let events: Vec<_> = ledger
            .recent()
            .map(|(seq, event)| {
                let mut item = json!({
                    "eventId": self.score_event_id(season, seq),
                    "tick": event.tick, "phase": season.phase(event.tick),
                    "playerId": self.player.id, "amount": event.amount,
                    "source": event.source(), "reason": event.reason,
                });
                if let Some(id) = &event.entity {
                    item["entityId"] = json!(id);
                }
                if let Some(id) = event.objective_id {
                    item["objectiveId"] = json!(id);
                }
                if let Some(core) = event.core_amount {
                    item["catalogSplit"] = json!({"shelf":event.amount-core,"core":core});
                }
                item
            })
            .collect();
        let breakdown = json!({
            "deliveries": self.report.delivered, "control": self.report.control_score,
            "combat": ledger.prior_combat + totals.combat,
            "objective": totals.objective,
        });
        let detail = json!({
            "trackedFromTick": ledger.since, "priorScore": ledger.prior_score,
            "bySource": totals, "byPhase": { "opening": opening, "expansion": expansion, "conflict": conflict },
            "droppedEvents": ledger.dropped, "events": events,
        });
        (breakdown, detail)
    }
}

// Credit through the same ledger, without feeding a reward back into progress.
fn objective(team: &mut Team, index: usize, tick: u64, rule: Rule) {
    let seq = team.post_score(
        index,
        ScoreEvent {
            tick,
            reason: Reason::ObjectiveCompleted,
            amount: rule.score_value.get(),
            entity: None,
            core_amount: None,
            objective_id: Some(rule.objective_id),
        },
    );
    team.objectives[index].complete(tick, seq);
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
    core: u32,
}

impl SiteIncome {
    pub fn add(&mut self, kind: Kind, room: Hex, amount: u32) {
        if amount == 0 {
            return;
        }
        if kind == Kind::Core {
            self.core += amount;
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
            team.settle_score(
                season,
                ScoreEvent {
                    tick,
                    reason,
                    amount: item.points,
                    entity: item.room.map(String::from),
                    core_amount: matches!(reason, Reason::CatalogIncome).then_some(self.core),
                    objective_id: None,
                },
            );
        }
    }
}
