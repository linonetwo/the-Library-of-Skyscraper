//! An outfit holds part handles, never a copy of an animation. Each direction
//! provides its own back-to-front draw order (e.g. hair behind the head).
use super::{Bone, Point};
use std::collections::BTreeMap;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Slot {
    Hair,
    InnerTop,
    InnerBottom,
    Top,
    Bottom,
    Coat,
    Boots,
    Held,
}

pub struct Wardrobe<T> {
    pub body: T,
    pub equipped: BTreeMap<Slot, T>,
}

impl<T> Wardrobe<T> {
    /// None in the draw order denotes the continuous base underneath clothing.
    pub fn layers<'a>(&'a self, order: &'a [Option<Slot>]) -> impl Iterator<Item = &'a T> {
        order.iter().filter_map(|slot| match slot {
            None => Some(&self.body),
            Some(item) => self.equipped.get(item),
        })
    }
}

/// The character stores dimensionless amounts. Skin and clothing vertices
/// carry matching local displacement vectors in metres, authored per cut.
#[derive(Clone, Copy, Default)]
pub struct Shape<T> {
    pub waist: T,
    pub bust: T,
    pub calf: T,
    pub tendon: T,
}

#[derive(Clone, Copy, Default)]
pub struct Pin {
    /// Rest position: fraction along the bone, then signed normal in metres.
    pub along: f32,
    pub normal: f32,
    pub deltas: Shape<Point>,
}

impl Pin {
    /// Resolve the rest shape before following the current joint orientation.
    pub fn place(self, bone: Bone, shape: Shape<f32>) -> Point {
        let d = self.deltas;
        let offset = |axis: usize| {
            shape.waist * d.waist[axis]
                + shape.bust * d.bust[axis]
                + shape.calf * d.calf[axis]
                + shape.tendon * d.tendon[axis]
        };
        bone.socket(self.along)
            .map([offset(0), self.normal + offset(1)])
    }
}

#[cfg(test)]
mod tests;
