//! Private, bounded decision evidence. Never part of state, observations or the edit log.
mod facilities;
pub(super) use facilities::Settlement;
mod record;
#[cfg(test)]
mod tests;

use super::world::World;
use record::Frame;
pub(super) use record::Turn;
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};
use std::collections::VecDeque;

const RECENT: usize = 64;
const MAX_PAGE: usize = 24;

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Timeline {
    // Unknown for seats admitted before timelines existed.
    joined_at_tick: Option<u64>,
    #[serde(serialize_with = "checkpoint")]
    frames: VecDeque<Frame>,
}

// The authority already checkpoints each batch of turns. Don't rewrite a rolling
// replay with every live checkpoint. The final checkpoint keeps the whole tail.
fn checkpoint<S: Serializer>(frames: &VecDeque<Frame>, serializer: S) -> Result<S::Ok, S::Error> {
    let keep = if frames.back().is_some_and(|f| f.settled) {
        RECENT
    } else if frames.iter().rev().take(5).any(Frame::tracks_flight) {
        // Two wind-up ticks and two segments, including the initial order.
        5
    } else {
        1
    };
    serializer.collect_seq(frames.iter().skip(frames.len().saturating_sub(keep)))
}

impl Timeline {
    pub fn new(tick: u64) -> Self {
        Self {
            joined_at_tick: Some(tick),
            frames: VecDeque::new(),
        }
    }

    fn push(&mut self, frame: Frame) {
        while self.frames.len() >= RECENT {
            self.frames.pop_front();
        }
        self.frames.push_back(frame);
    }

    // Half-open intervals over the entire retained history, not just this page.
    // A null left endpoint explicitly denotes unknown pre-upgrade coverage.
    fn gaps(&self, tick: u64) -> Vec<Value> {
        let mut expected = self.joined_at_tick;
        let mut gaps = vec![];
        for next in self.frames.iter().map(|f| f.tick).chain([tick]) {
            if expected.is_none_or(|start| start < next) && next > 0 {
                gaps.push(json!({"fromTick":expected, "toTick":next}));
            }
            expected = Some(next + 1);
        }
        gaps
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Page {
    before_tick: Option<u64>,
    limit: Option<usize>,
}

impl World {
    pub(super) fn timeline(&self, owner: &str, page: Page) -> Value {
        let timeline = &self.teams[owner].timeline;
        let limit = page.limit.unwrap_or(12).clamp(1, MAX_PAGE);
        let end = timeline
            .frames
            .partition_point(|f| f.tick < page.before_tick.unwrap_or(self.tick));
        let start = end.saturating_sub(limit);
        let frames: Vec<_> = timeline.frames.range(start..end).collect();
        let next = (start > 0).then(|| frames[0].tick);
        json!({
            "seasonId": self.season.id, "playerId": owner, "tick": self.tick,
            "joinedAtTick": timeline.joined_at_tick, "gaps": timeline.gaps(self.tick),
            "nextBeforeTick": next, "frames": frames,
        })
    }
}
