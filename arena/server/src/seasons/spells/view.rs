use super::{super::world::World, Hex, INK, Pending, Point, Value, json};
use std::collections::VecDeque;

#[derive(Debug)]
pub(super) struct Finish {
    pub cast: Pending,
    pub tick: u64,
    pub phase: &'static str,
    pub impact: Option<Point>,
    pub damage: u32,
}

#[derive(Default, Debug)]
pub(in crate::seasons) struct Cues(pub(super) VecDeque<Finish>);

impl World {
    pub(in crate::seasons) fn spell_view(&self, room: Hex, owner: &str) -> Vec<Value> {
        let visible = self.spotter(owner);
        let mut events = vec![];
        let mut push = |c: &Pending, result: Option<&Finish>| {
            if c.room != room {
                return;
            }
            let a = &self.actors[&c.actor];
            let b = &self.actors[&c.target];
            if a.owner != owner && b.owner != owner {
                return;
            }
            if a.room_id != room || !visible(a) || (a.hp == 0 && a.owner != owner) {
                return;
            }
            let target = b.room_id == room && visible(b) && (b.hp > 0 || b.owner == owner);
            let phase = result.map_or("started", |r| r.phase);
            let cast_id = format!("{}:{}", c.start, c.actor);
            events.push(json!({"id":format!("{cast_id}:{phase}"),"castId":cast_id,
                "skillId":"ink-strike","tick":result.map_or(c.start,|r|r.tick),
                "phase":phase,"releaseTick":c.start+INK.release_delay_ticks,
                "source":a.id,"origin":c.origin,
                "target":target.then_some(&b.id),
                "impact":result.and_then(|r|r.impact).filter(|_|target),
                "damage":result.filter(|_|target).map(|r|r.damage)}));
        };
        for r in &self.casts.0 {
            push(&r.cast, Some(r))
        }
        for c in self.teams.values().filter_map(|t| t.ink.pending.as_ref()) {
            push(c, None)
        }
        events
    }
}
