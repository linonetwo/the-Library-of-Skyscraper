//! Private record of committed decisions. Result ticks match the team's replay.
use super::world::Program;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Health {
    first_tick: Option<u64>,
    decisions: u64,
    failures: u64,
    incidents: VecDeque<Incident>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Incident {
    source_hash: String,
    published_at_tick: u64,
    first_tick: u64,
    last_tick: u64,
    failures: u64,
    message: String,
    recovered_at_tick: Option<u64>,
}

impl Health {
    pub(super) fn observe(&mut self, tick: u64, program: &Program, error: Option<&str>) {
        self.first_tick.get_or_insert(tick);
        self.decisions += 1;
        let previous = self
            .incidents
            .back_mut()
            .filter(|i| i.last_tick + 1 == tick && i.published_at_tick == program.published);
        let Some(message) = error else {
            if let Some(i) = previous {
                i.recovered_at_tick = Some(tick);
            }
            return;
        };
        self.failures += 1;
        if let Some(i) = previous.filter(|i| i.message == message) {
            i.last_tick = tick;
            i.failures += 1;
            return;
        }
        if self.incidents.len() == 6 {
            self.incidents.pop_front();
        }
        self.incidents.push_back(Incident {
            source_hash: program.script.bundle["sourceHash"].as_str().unwrap().into(),
            published_at_tick: program.published,
            first_tick: tick,
            last_tick: tick,
            failures: 1,
            message: message.into(),
            recovered_at_tick: None,
        });
    }
}
