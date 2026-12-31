//! All contacts use the same feet as the hall view. A teammate can spot
//! a target for the squad; the attack still starts at the individual shooter.
use super::{Hex, World, furnishing};
#[cfg(test)]
mod tests;
use crate::seasons::world::Actor;
use skyscraper_arena_server::{
    Point3Milli as Point,
    atrium::{self, Channel},
};

pub(in crate::seasons) fn occupants<'a>(
    actors: &'a [&'a Actor],
) -> impl Iterator<Item = (&'a Actor, Point)> {
    actors
        .iter()
        .copied()
        .zip(furnishing::formation(actors.len()))
        .map(|(actor, (x, y))| (actor, actor.hall_position(x, y)))
}

fn eyes(mut foot: Point) -> Point {
    foot.z += 1600;
    foot
}

pub(super) fn feet(actor: &Actor, room: &[&Actor]) -> Point {
    occupants(room).find(|(a, _)| a.id == actor.id).unwrap().1
}

pub(in crate::seasons) fn clear_shot(room: &[&Actor], source: &Actor, target: &Actor) -> bool {
    if source.hall_step.is_none() && target.hall_step.is_none() {
        return true;
    }
    atrium::trace(
        eyes(feet(source, room)),
        eyes(feet(target, room)),
        Channel::Projectile,
    )
    .is_ok()
}

pub(in crate::seasons) fn tower_shot(room: &[&Actor], target: &Actor) -> bool {
    target.hall_step.is_none()
        || atrium::trace(
            Point {
                x: 18_000,
                y: 15_000,
                z: 3200,
            },
            eyes(feet(target, room)),
            Channel::Projectile,
        )
        .is_ok()
}

impl World {
    pub(super) fn present(&self, room: Hex) -> Vec<&Actor> {
        self.actors
            .values()
            .filter(|a| a.hp > 0 && a.room_id == room)
            .collect()
    }

    pub(in crate::seasons) fn spotted(&self, owner: &str, target: &Actor) -> bool {
        if target.owner == owner {
            return true;
        }
        let mut observers = self.teams[owner]
            .actors
            .iter()
            .map(|id| &self.actors[id])
            .filter(|a| a.hp > 0 && a.room_id == target.room_id)
            .peekable();
        if observers.peek().is_none() {
            return target.hall_step.is_none();
        }
        let mut room = None;
        observers.any(|a| {
            if a.hall_step.is_none() && target.hall_step.is_none() {
                return true;
            }
            let room = room.get_or_insert_with(|| self.present(target.room_id));
            atrium::trace(
                eyes(feet(a, room)),
                eyes(feet(target, room)),
                Channel::Sight,
            )
            .is_ok()
        })
    }
}
