//! A cast spans several decisions. Freeze the worker's receipt at wind-up;
//! the authority alone decides hits against the geometry at release.
use super::{hex::Hex, world::Actor};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use skyscraper_arena_server::Point3Milli as Point;
use std::sync::LazyLock;

mod blink;
mod bolt;
pub(super) use bolt::Bolts;
mod net;
pub(super) use net::Nets;
mod release;
mod start;
mod view;
pub(super) use view::Cues;
#[cfg(test)]
mod tests;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ink {
    range_milli: i64,
    energy_cost: u32,
    max_energy: u32,
    regeneration_ticks: u64,
    release_delay_ticks: u64,
    recovery_ticks: u64,
    cooldown_ticks: u64,
    damage: u32,
}

static INK: LazyLock<Ink> = LazyLock::new(|| {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Book {
        ink_strike: Ink,
    }
    serde_json::from_str::<Book>(include_str!("../../../shared/seal-contest-v1.json"))
        .unwrap()
        .ink_strike
});

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Pending {
    actor: String,
    target: String,
    room: Hex,
    origin: Point,
    start: u64,
    source: String,
    failure: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    landing: Option<blink::Landing>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bolt: Option<usize>,
}

impl Pending {
    fn skill(&self) -> &'static str {
        match self.landing.map(|l| l.kind) {
            Some(blink::Ground::Step) => "blink",
            Some(blink::Ground::Net) => "slow-net",
            None if self.bolt.is_some() => "folio-bolt",
            None => "ink-strike",
        }
    }

    fn release_tick(&self) -> u64 {
        self.start
            + if self.landing.is_some() || self.bolt.is_some() {
                blink::DELAY
            } else {
                INK.release_delay_ticks
            }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Focus {
    energy: u32,
    regen: u64,
    ready: u64,
    busy: u64,
    pending: Option<Pending>,
    last: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    blink: Option<blink::Book>,
    #[serde(default)]
    net_ready: u64,
    #[serde(default)]
    bolt_ready: u64,
}

impl Default for Focus {
    fn default() -> Self {
        Self {
            energy: INK.max_energy,
            regen: 0,
            ready: 0,
            busy: 0,
            pending: None,
            last: None,
            blink: None,
            net_ready: 0,
            bolt_ready: 0,
        }
    }
}

impl Focus {
    pub fn casting(&self) -> bool {
        self.pending.is_some()
    }
    pub fn receipt(&self, tick: u64) -> Option<Value> {
        self.last.as_ref().filter(|v| v["tick"] == tick).cloned()
    }
    pub fn locked(&self, actor: &Actor, tick: u64) -> bool {
        actor.role == "guard" && self.busy > tick
    }
    pub fn status(&self) -> Value {
        json!({"energy":self.energy,"maxEnergy":INK.max_energy,
            "castReadyTick":self.ready,"busyUntil":self.busy,
            "releaseTick":self.pending.as_ref().map(Pending::release_tick),"last":self.last})
    }
}
