//! A released arrow owns its direction and clock, independent of the next rule.
use super::{Actor, Hex, Pending, Point, Value, json};
use crate::seasons::world::World;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

mod aim;
mod flight;
mod view;

pub(super) const COST: u32 = 2;
pub(super) const COOLDOWN: u64 = 12;
pub(super) const STEPS: u64 = 2;
const DISTANCE: i64 = 4000;
const DAMAGE: u32 = 12;

#[derive(Debug, Default, Serialize, Deserialize)]
pub(in crate::seasons) struct Bolts {
    pub(super) active: Vec<Flight>,
    #[serde(skip)]
    events: VecDeque<Segment>,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Flight {
    cast: Pending,
    step: Point,
    layout: String,
}

#[derive(Debug)]
struct Segment {
    cast: Pending,
    tick: u64,
    seq: u8,
    from: Point,
    to: Point,
    phase: &'static str,
    target: Option<String>,
    reason: Option<&'static str>,
    damage: u32,
    surface: Option<String>,
}

pub(super) fn muzzle(mut origin: Point) -> Point {
    origin.z += 1600;
    origin
}
