use super::{Hex, World};
use skyscraper_arena_server::{
    Point3Milli as Point,
    atrium::{self, Contact, Fraction},
};

#[cfg(test)]
mod tests;

impl World {
    pub(super) fn cover_entry(&self, room: Hex, from: Point, to: Point) -> Option<Fraction> {
        if from.z.max(to.z) < atrium::STOREY || from.z.min(to.z) >= 2 * atrium::STOREY {
            return None;
        }
        self.hall_plan(room)
            .screens
            .iter()
            .filter_map(|s| s.entry(from, to))
            .min()
    }

    /// `bodies` is the caller's pre-combat live PVE snapshot for this hall.
    pub(in crate::seasons) fn first_contact<'a>(
        &self,
        room: Hex,
        from: Point,
        to: Point,
        bodies: &[(&'a str, Point)],
    ) -> Option<Contact<'a>> {
        atrium::first_contact(from, to, self.cover_entry(room, from, to), bodies)
    }
}
