use super::*;
use crate::seasons::pve;
use skyscraper_arena_server::atrium::support_at;

fn displacement(a: Point, b: Point) -> Point {
    Point {
        x: b.x - a.x,
        y: b.y - a.y,
        z: b.z - a.z,
    }
}

fn square(d: Point) -> i64 {
    d.x * d.x + d.y * d.y + d.z * d.z
}

fn in_range(a: Point, b: Point) -> bool {
    (1..=(DISTANCE * STEPS as i64).pow(2)).contains(&square(displacement(a, b)))
}

// One normalization at launch. Subsequent segments never read the target.
fn velocity(a: Point, b: Point) -> Point {
    const SCALE: i64 = 1 << 16;
    let d = displacement(a, b);
    let norm = (square(d) * SCALE * SCALE - 1).isqrt() + 1;
    let component = |v| v * DISTANCE * SCALE / norm;
    Point {
        x: component(d.x),
        y: component(d.y),
        z: component(d.z),
    }
}

impl World {
    fn in_sight(&self, actor: &Actor, target: &Actor) -> bool {
        let from = actor.hall_position();
        let to = target.hall_position();
        actor.hp > 0
            && target.owner == pve::OWNER
            && target.hp > 0
            && actor.room_id == target.room_id
            && in_range(from, to)
            && self.spotter(&actor.owner)(target)
            && support_at(from).is_some()
            && support_at(to).is_some()
    }

    pub(in crate::seasons) fn bolt_target(&self, actor: &Actor, id: &str) -> Option<&Actor> {
        self.bolts.as_ref()?;
        self.teams[&actor.owner].ink.blink.as_ref()?;
        self.guards()
            .find(|g| g.id == id && self.in_sight(actor, g))
    }

    pub(in crate::seasons) fn bolt_view(&self, owner: &str) -> Option<Value> {
        self.bolts.as_ref()?;
        let team = &self.teams[owner];
        let actor = &self.actors[&team.actors[2]];
        let known = team.ink.blink.is_some();
        let mut targets = Vec::new();
        if known {
            for g in self.guards().filter(|g| self.in_sight(actor, g)) {
                let p = muzzle(g.hall_position());
                targets.push(json!({"id":g.id,"x":p.x,"y":p.y,"z":p.z}));
            }
        }
        Some(
            json!({"known":known,"actorId":actor.id,"readyTick":team.ink.bolt_ready,"targets":targets}),
        )
    }

    pub(in crate::seasons::spells) fn launch(&self, cast: &Pending) -> Option<Flight> {
        let actor = &self.actors[&cast.actor];
        let g = self.bolt_target(actor, &cast.target)?;
        (actor.room_id == cast.room && actor.hall_position() == cast.origin).then(|| Flight {
            revision: Revision::ThroughWell,
            step: velocity(cast.origin, g.hall_position()),
            cast: cast.clone(),
            layout: self.bolt_layout(cast.room),
        })
    }
}

#[test]
fn aim_uses_actual_height_and_rounds_inward() {
    let a = Point {
        x: 17400,
        y: 15600,
        z: 5000,
    };
    let b = Point {
        x: 19200,
        y: 18000,
        z: 0,
    };
    assert_eq!(
        velocity(a, b),
        Point {
            x: 1234,
            y: 1646,
            z: -3429
        }
    );
    assert_eq!(
        velocity(a, Point { y: 15000, ..b }),
        Point {
            x: 1346,
            y: -448,
            z: -3739
        }
    );
    assert!(in_range(a, Point { z: 13000, ..a }));
    assert!(!in_range(a, Point { z: 13001, ..a }));
    assert!(!in_range(a, a));
}
