//! Only authoritative receipts and the season clock can raise a warning.
use super::{CORE, Hex, ROOM, ResourcePoint, encounter::WARNING};
use crate::seasons::{
    schedule::{Phase, Season},
    sight::Kind,
};
use serde::Serialize;

const THRESHOLD: u32 = 10;

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
enum Trigger {
    ResourcePressure,
    ResearchStarted,
    Time,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::seasons) struct Warning {
    trigger: Trigger,
    threshold: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) spawn_at_tick: Option<u64>,
}

impl ResourcePoint {
    // Mark every eligible room, including unused shelves. No indication of
    // progress, occupancy, remaining budget or when a hidden guard died.
    pub(in crate::seasons) fn warning(&self, room: Hex, kind: Kind) -> Option<Warning> {
        let (trigger, threshold, state) = if room == ROOM {
            (Trigger::ResourcePressure, THRESHOLD, Some(&self.resource))
        } else {
            let extra = self.extra.as_ref()?;
            let trigger = match kind {
                Kind::Shelf => Trigger::ResearchStarted,
                Kind::Core => Trigger::Time,
                _ => return None,
            };
            (trigger, 1, extra.get(&room))
        };
        Some(Warning {
            trigger,
            threshold,
            spawn_at_tick: state.and_then(|s| s.spawn_at),
        })
    }

    pub(in crate::seasons) fn harvested(&mut self, tick: u64, room: Hex, amount: u32) {
        let state = &mut self.resource;
        if room != ROOM || !state.ready(tick) {
            return;
        }
        state.gathered += amount;
        if state.gathered >= THRESHOLD {
            state.gathered = 0;
            state.warn(tick + 1);
        }
    }

    pub(in crate::seasons) fn studied(&mut self, tick: u64, room: Hex, season: &Season) {
        // Successful study is possible only on a shelf or the core. Keep
        // the entry after retirement: one encounter per shelf, not per team.
        if room != CORE
            && season.phase(tick) == Phase::Expansion
            && let Some(extra) = &mut self.extra
            && let std::collections::btree_map::Entry::Vacant(entry) = extra.entry(room)
        {
            entry.insert(Default::default()).warn(tick + 1);
        }
    }

    pub(in crate::seasons) fn advance(&mut self, tick: u64, season: &Season) {
        self.resource.advance(ROOM, tick);
        let Some(extra) = &mut self.extra else { return };
        for (&room, state) in extra.iter_mut() {
            state.advance(room, tick);
        }
        if season.phase(tick) == Phase::Conflict && season.phase(tick + WARNING) == Phase::Conflict
        {
            let state = extra.entry(CORE).or_default();
            if state.ready(tick) {
                state.warn(tick);
            }
        }
    }
}
