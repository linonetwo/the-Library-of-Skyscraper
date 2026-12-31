//! One automatic, private goal per phase. Only settled score facts can advance it.
use super::{
    schedule::{Phase, Season},
    score::{Reason, ScoreEvent},
    world::Team,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{num::NonZeroU32, sync::LazyLock};

#[cfg(test)]
mod tests;

const PHASES: [Phase; 3] = [Phase::Opening, Phase::Expansion, Phase::Conflict];

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Id {
    Delivery,
    Shelf,
    Core,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Rule {
    pub objective_id: Id,
    progress_required: NonZeroU32,
    pub score_value: NonZeroU32,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Rules {
    opening: Rule,
    expansion: Rule,
    conflict: Rule,
}

pub(super) static DEFAULTS: LazyLock<Rules> = LazyLock::new(|| {
    serde_json::from_str(include_str!("objectives.json")).expect("season objective configuration")
});

impl Rules {
    fn at(self, index: usize) -> Rule {
        [self.opening, self.expansion, self.conflict][index]
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Progress {
    amount: u32,
    // Decision tick and durable team-local reward sequence. Independent of tail eviction.
    #[serde(skip_serializing_if = "Option::is_none")]
    completion: Option<(u64, u64)>,
}

impl Progress {
    pub fn advance(&mut self, rules: Rules, index: usize, event: &ScoreEvent) -> Option<Rule> {
        let rule = rules.at(index);
        if self.completion.is_some() {
            return None;
        }
        let gain = match (rule.objective_id, event.reason) {
            (Id::Delivery, Reason::Delivery) => 1,
            (Id::Shelf, Reason::CatalogIncome) => event.amount - event.core_amount?,
            (Id::Core, Reason::CatalogIncome) => event.core_amount?,
            _ => return None,
        };
        let required = rule.progress_required.get();
        self.amount = required.min(self.amount.saturating_add(gain));
        (self.amount == required).then_some(rule)
    }

    pub fn complete(&mut self, tick: u64, sequence: u64) {
        self.completion = Some((tick, sequence));
    }
}

impl Team {
    fn objective_view(&self, season: &Season, tick: u64, index: usize) -> Value {
        let Some(rules) = season.objective_rules else {
            return Value::Null;
        };
        let rule = rules.at(index);
        let counter = &self.objectives[index];
        let duration = season.tick_at(season.ends_at);
        // Same integer thirds as Season::phase, including non-divisible durations.
        let start = (duration * index as u64).div_ceil(3);
        let end = (duration * (index as u64 + 1)).div_ceil(3);
        let state = if counter.completion.is_some() {
            "completed"
        } else if tick >= end {
            "expired"
        } else if tick < start {
            "available"
        } else {
            "active"
        };
        let metric = match rule.objective_id {
            Id::Delivery => "deliveries",
            Id::Shelf => "shelfScore",
            Id::Core => "coreScore",
        };
        json!({
            "objectiveId": rule.objective_id, "phase": PHASES[index], "state": state,
            "metric": metric, "progress": counter.amount, "progressRequired": rule.progress_required,
            "scoreValue": rule.score_value, "startsAtTick":start, "expiresAtTick":end,
            "completedAtTick":counter.completion.map(|(tick,_)| tick),
            "rewardEventId":counter.completion.map(|(_,seq)| self.score_event_id(season, seq)),
        })
    }

    pub(super) fn objective_views(&self, season: &Season, tick: u64) -> Vec<Value> {
        if season.objective_rules.is_none() {
            return Vec::new();
        }
        (0..PHASES.len())
            .map(|i| self.objective_view(season, tick, i))
            .collect()
    }

    pub(super) fn current_objective(&self, season: &Season, tick: u64) -> Value {
        let phase = season.phase(tick);
        PHASES
            .iter()
            .position(|&p| p == phase)
            .map_or(Value::Null, |i| self.objective_view(season, tick, i))
    }
}
