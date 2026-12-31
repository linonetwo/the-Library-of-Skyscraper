//! Only the caster's team receives the authorized, historical part of a flight.
use super::*;
use skyscraper_arena_server::atrium::{Surface, support_at};

impl Pending {
    pub(in crate::seasons::spells) fn bolt_cue(&self, seq: u8, tick: u64, phase: &str) -> Value {
        let id = format!("{}:{}", self.start, self.actor);
        let surface = support_at(self.origin).map(|s| match s {
            Surface::Floor(i) => format!("floor:{i}"),
            Surface::Bridge => "bridge".into(),
            Surface::Stair(i) => format!("stair:{i}"),
        });
        json!({
            "id":format!("{id}:bolt:{seq}"), "castId":id, "seq":seq,
            "tick":tick, "startedTick":self.start, "releaseTick":self.release_tick(),
            "skillId":"folio-bolt", "fxRevision":"quillFlight-v1", "phase":phase,
            "source":self.actor, "origin":self.origin, "originSurface":surface,
            "muzzle":muzzle(self.origin), "damage":0,
        })
    }
}

impl Segment {
    fn cue(&self) -> Value {
        let mut cue = self.cast.bolt_cue(self.seq, self.tick, self.phase);
        cue["segment"] = json!({
            "from":self.from, "to":self.to, "fromTick":self.tick-1, "toTick":self.tick
        });
        // Do not recover a target from the aim or the live roster: the guard
        // may have moved, retired, or already been replaced by a new spawn.
        if self.phase == "hit" && self.damage > 0 {
            cue["target"] = json!(self.target);
            cue["damage"] = json!(self.damage);
            cue["impact"] = json!(self.to);
        } else if let Some(reason) = self.reason {
            cue["reason"] = json!(reason);
            if reason == "cover" {
                cue["impact"] = json!(self.to);
                if let Some(surface) = &self.surface {
                    cue["impactSurface"] = json!(surface);
                }
            }
        }
        cue
    }
}

impl World {
    pub(in crate::seasons::spells) fn append_bolt_segments(
        &self,
        room: Hex,
        owner: &str,
        events: &mut Vec<Value>,
    ) {
        if let Some(bolts) = &self.bolts {
            for segment in &bolts.events {
                if segment.cast.room == room && self.actors[&segment.cast.actor].owner == owner {
                    events.push(segment.cue());
                }
            }
        }
    }

    pub(in crate::seasons) fn bolt_receipts(&self, owner: &str, tick: u64) -> Vec<Value> {
        let Some(bolts) = &self.bolts else {
            return Vec::new();
        };
        let mut receipts = Vec::new();
        let mut append = |cast: &Pending, mut cue: Value| {
            cue["observedTick"] = json!(cast.start - 1);
            cue["intentIndex"] = json!(cast.bolt);
            cue["skillSourceHash"] = json!(cast.source);
            cue["recipeRev"] = json!("folio-bolt-v1");
            cue["roomId"] = json!(cast.room);
            cue["layoutId"] = json!(self.bolt_layout(cast.room));
            receipts.push(cue);
        };
        for finish in &self.casts.0 {
            let cast = &finish.cast;
            if finish.tick == tick && cast.bolt.is_some() && self.actors[&cast.actor].owner == owner
            {
                append(cast, cast.bolt_cue(1, tick, finish.phase));
            }
        }
        for segment in &bolts.events {
            if segment.tick == tick && self.actors[&segment.cast.actor].owner == owner {
                append(&segment.cast, segment.cue());
            }
        }
        receipts
    }
}

#[test]
fn only_the_owner_sees_the_recorded_contact_after_the_guard_retires() {
    use crate::seasons::{schedule::Schedule, spells::view::Finish};

    let mut world = World::new(Schedule::new("test", 2).unwrap().current(0), 0);
    world.join("one".into());
    world.join("two".into());
    assert!(world.state("p1").get("folioBolt").is_none());
    let actor = &world.actors["p1-guard"];
    let room = actor.room_id;
    let cast = Pending {
        actor: actor.id.clone(),
        target: "original-aim".into(),
        room,
        origin: actor.hall_position(),
        start: 1,
        source: "private-source".into(),
        failure: None,
        landing: None,
        bolt: Some(0),
    };
    world.bolts = Some(Bolts::default());
    world.tick = 4;
    world.casts.0.push_back(Finish {
        cast: cast.clone(),
        tick: 3,
        phase: "released",
        impact: None,
        damage: 0,
    });
    let from = muzzle(cast.origin);
    let to = Point {
        x: from.x + 800,
        ..from
    };
    world.bolts.as_mut().unwrap().events.push_back(Segment {
        cast,
        tick: 4,
        seq: 2,
        from,
        to,
        phase: "hit",
        target: Some("actual-contact".into()),
        reason: None,
        damage: 4,
        surface: None,
    });
    world.actors.get_mut("p1-guard").unwrap().room_id = Hex(9, 0);
    let cues = world.spell_view(room, "p1");
    assert_eq!(cues.len(), 2);
    assert_eq!(cues[0]["seq"], 1);
    assert!(cues[0].get("target").is_none());
    assert_eq!(cues[1]["target"], "actual-contact");
    assert_eq!(cues[1]["impact"], json!(to));
    assert_eq!(cues[1]["segment"]["fromTick"], 3);
    assert_eq!(cues[1]["segment"]["toTick"], 4);
    assert!(!json!(cues).to_string().contains("private-source"));
    assert!(world.spell_view(room, "p2").is_empty());
    assert!(world.spell_view(Hex(9, 0), "p1").is_empty());
    assert!(world.bolt_receipts("p2", 4).is_empty());
    let receipts = world.bolt_receipts("p1", 4);
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["observedTick"], 0);
    assert_eq!(receipts[0]["intentIndex"], 0);
    assert_eq!(receipts[0]["skillSourceHash"], "private-source");
    assert_eq!(receipts[0]["damage"], 4);
}
