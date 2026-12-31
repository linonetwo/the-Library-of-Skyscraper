//! One short step towards the target selected before the volley. No pursuit
//! survives the frame or replaces an attack, even during a slowdown.
use super::{Actor, Hex, ROOM, ResourcePoint, World};
use skyscraper_arena_server::{
    Point3Milli as Point,
    atrium::{self, Channel},
};

const STEP: i64 = 1000;
const GAP: i64 = 1000;

fn step(from: Point, to: Point, speed: u32) -> Point {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let square = dx * dx + dy * dy;
    if square <= GAP * GAP {
        return from;
    }
    // Round length up for the divisor, down for the remaining travel budget.
    let length = (square - 1).isqrt() + 1;
    let travel = (STEP * i64::from(speed.min(1000)) / 1000).min(square.isqrt() - GAP);
    Point {
        x: from.x + dx * travel / length,
        y: from.y + dy * travel / length,
        z: from.z,
    }
}

#[test]
fn speed_is_per_mille_and_rounding_never_exceeds_the_budget_or_closes_the_gap() {
    let from = Point {
        x: 19_200,
        y: 15_000,
        z: 0,
    };
    let to = Point { x: 12_000, ..from };
    for speed in [0, 650, 1000] {
        assert_eq!(step(from, to, speed).x, from.x - i64::from(speed));
        let next = step(from, Point { y: 12_100, ..to }, speed);
        assert!((next.x - from.x).pow(2) + (next.y - from.y).pow(2) <= i64::from(speed).pow(2));
    }
    let near = Point { x: 18_100, ..from };
    let last = step(from, near, 650);
    assert_eq!(last.x, near.x + GAP);
    assert_eq!(step(last, near, 1000), last);
}

impl ResourcePoint {
    fn guard_at(&self, room: Hex) -> Option<&Actor> {
        if room == ROOM {
            self.resource.guard.as_ref()
        } else {
            self.extra.as_ref()?.get(&room)?.guard.as_ref()
        }
    }

    fn guard_at_mut(&mut self, room: Hex) -> Option<&mut Actor> {
        if room == ROOM {
            self.resource.guard.as_mut()
        } else {
            self.extra.as_mut()?.get_mut(&room)?.guard.as_mut()
        }
    }
}

impl World {
    pub(in crate::seasons) fn pve_next_position(&self, a: &Actor, target: &Actor) -> Point {
        let from = a.hall_position();
        let to = target.hall_position();
        if !self.pve_mobile()
            || a.owner != super::OWNER
            || a.hp == 0
            || target.hp == 0
            || a.room_id != target.room_id
            || from.z != to.z
            || atrium::support_at(from) != atrium::support_at(to)
            || !self.sees(a, target)
            || !self.clear_shot(a, target)
            || !self.clear_line(a.room_id, from, to, Channel::Walk)
        {
            return from;
        }
        let next = step(from, to, self.pve_speed(a));
        if self.clear_line(a.room_id, from, next, Channel::Walk) {
            next
        } else {
            from
        }
    }

    pub(in crate::seasons) fn pursue(&mut self, pursuits: Vec<(Hex, String)>) {
        for (room, target) in pursuits {
            let Some(guard) = self.resource_pve.as_ref().and_then(|p| p.guard_at(room)) else {
                continue;
            };
            let next = self.pve_next_position(guard, &self.actors[&target]);
            if next != guard.hall_position()
                && let Some(actor) = self
                    .resource_pve
                    .as_mut()
                    .and_then(|p| p.guard_at_mut(room))
            {
                actor.pve_position = Some(next);
            }
        }
    }
}
