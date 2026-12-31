//! Squad contacts and individual shots share the same world-space endpoints.
use super::{Hex, World};
use crate::seasons::world::Actor;
use skyscraper_arena_server::{
    Point3Milli as Point,
    atrium::{self, Channel},
};

#[cfg(test)]
mod tests;

const TOWER: Point = Point {
    x: 18_000,
    y: 15_000,
    z: 3200,
};

fn eyes(mut point: Point) -> Point {
    point.z += 1600;
    point
}

impl World {
    /// One room-local gate for static geometry and future room-specific cover.
    pub(in crate::seasons) fn clear_line(
        &self,
        id: Hex,
        from: Point,
        to: Point,
        channel: Channel,
    ) -> bool {
        if channel == Channel::Projectile {
            // Unlike a flying projectile, the boolean API rejects either
            // endpoint outside the hall before doing any arithmetic.
            return atrium::inside(from)
                && atrium::inside(to)
                && self.first_contact(id, from, to, &[]).is_none();
        }
        atrium::trace(from, to, channel).is_ok() && self.cover_entry(id, from, to).is_none()
    }

    pub(in crate::seasons) fn clear_shot(&self, a: &Actor, b: &Actor) -> bool {
        a.room_id == b.room_id
            && self.clear_line(
                a.room_id,
                eyes(a.hall_position()),
                eyes(b.hall_position()),
                Channel::Projectile,
            )
    }

    pub(in crate::seasons) fn sees(&self, a: &Actor, b: &Actor) -> bool {
        a.room_id == b.room_id
            && self.clear_line(
                a.room_id,
                eyes(a.hall_position()),
                eyes(b.hall_position()),
                Channel::Sight,
            )
    }

    pub(in crate::seasons) fn tower_shot(&self, a: &Actor) -> bool {
        self.clear_line(
            a.room_id,
            TOWER,
            eyes(a.hall_position()),
            Channel::Projectile,
        )
    }

    /// Callers have already limited rooms to the team's two-hex strategic view.
    pub(in crate::seasons) fn spotter(&self, owner: &str) -> impl Fn(&Actor) -> bool {
        let sees = self.point_spotter(owner);
        move |a| a.owner == owner || sees(a.room_id, a.hall_position())
    }

    pub(in crate::seasons) fn point_spotter(&self, owner: &str) -> impl Fn(Hex, Point) -> bool {
        // Resolve at most three observer positions once for the whole query.
        let observers = self.teams[owner].actors.each_ref().map(|key| {
            let a = &self.actors[key];
            (a.hp > 0).then(|| (a.room_id, eyes(a.hall_position())))
        });
        move |id, foot| {
            let to = eyes(foot);
            let mut local = false;
            for &(room, from) in observers.iter().flatten() {
                if room == id {
                    local = true;
                    if self.clear_line(id, from, to, Channel::Sight) {
                        return true;
                    }
                }
            }
            if self
                .sites
                .get(&id)
                .is_some_and(|s| s.tower > 0 && s.owner.as_deref() == Some(owner))
            {
                return self.clear_line(id, TOWER, to, Channel::Sight);
            }
            // A climb begins on the ground. Route membership is not a height.
            !local && foot.z == 0
        }
    }
}
