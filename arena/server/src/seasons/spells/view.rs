use super::{super::world::World, Hex, Pending, Point, Value, json};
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
        let sees = self.point_spotter(owner);
        let visible = |a: &super::Actor| a.owner == owner || sees(room, a.hall_position());
        let mut events = vec![];
        let mut push = |c: &Pending, result: Option<&Finish>| {
            if c.room != room {
                return;
            }
            let a = &self.actors[&c.actor];
            if c.bolt.is_some() {
                if a.owner == owner {
                    let (seq, tick, phase) =
                        result.map_or((0, c.start, "started"), |r| (1, r.tick, r.phase));
                    events.push(c.bolt_cue(seq, tick, phase));
                }
                return;
            }
            let target = self.actors.get(&c.target);
            if c.landing.is_none() && a.owner != owner && !target.is_some_and(|b| b.owner == owner)
            {
                return;
            }
            if a.room_id != room || !visible(a) || (a.hp == 0 && a.owner != owner) {
                return;
            }
            if a.owner != owner
                && let Some(landing) = c.landing
                && (!sees(room, c.origin) || !sees(room, landing.point))
            {
                return;
            }
            let target = target
                .filter(|b| b.room_id == room && visible(b) && (b.hp > 0 || b.owner == owner));
            let known = target.is_some() || c.landing.is_some();
            let phase = result.map_or("started", |r| r.phase);
            let cast_id = format!("{}:{}", c.start, c.actor);
            events.push(json!({"id":format!("{cast_id}:{phase}"),"castId":cast_id,
                "skillId":c.skill(),"tick":result.map_or(c.start,|r|r.tick),
                "phase":phase,"releaseTick":c.release_tick(),
                "source":a.id,"origin":c.origin,
                "target":target.map(|b|&b.id),
                "destination":c.landing.map(|l|l.point),
                "impact":result.and_then(|r|r.impact).filter(|_|known),
                "damage":if c.landing.is_some(){Some(0)}else{result.filter(|_|known).map(|r|r.damage)}}));
        };
        for r in &self.casts.0 {
            push(&r.cast, Some(r))
        }
        for c in self.teams.values().filter_map(|t| t.ink.pending.as_ref()) {
            push(c, None)
        }
        self.append_bolt_segments(room, owner, &mut events);
        events
    }
}
