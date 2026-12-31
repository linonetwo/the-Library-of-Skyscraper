//! Ground effects share a clipped footprint with the hall renderer.
use super::{
    Actor, Hex, Point, Value,
    blink::{Ground, Landing},
    json,
};
use crate::seasons::world::World;
use serde::{Deserialize, Serialize};

mod footprint;

pub(super) const COST: u32 = 2;
pub(super) const COOLDOWN: u64 = 12;
const LIFETIME: u64 = 6;
const SPEED: u32 = 650;
const RADIUS: i64 = 1500;

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
pub(in crate::seasons) struct Nets(Vec<Field>);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Field {
    id: String,
    room: Hex,
    center: Point,
    start: u64,
    polygon: Vec<Point>,
}

impl Field {
    fn end(&self) -> u64 {
        self.start + LIFETIME
    }
}

impl Nets {
    pub(super) fn settle(&mut self, tick: u64, mut added: Vec<Field>) {
        self.0.retain(|n| tick < n.end());
        // Coincident releases share the same area, duration and non-stacking effect.
        added.sort_by(|a, b| (&a.room, &a.id).cmp(&(&b.room, &b.id)));
        added.dedup_by(|a, b| a.room == b.room && a.id == b.id);
        self.0.extend(added);
    }
}

impl World {
    pub(in crate::seasons) fn net_view(&self, owner: &str) -> Value {
        let team = &self.teams[owner];
        let actor = &self.actors[&team.actors[2]];
        let known = self.nets.is_some() && team.ink.blink.is_some();
        let anchors: Vec<_> = if known && actor.hp > 0 {
            self.anchors(actor)
                .map(|l| json!({"id":l.id(),"x":l.point.x,"y":l.point.y,"z":l.point.z}))
                .collect()
        } else {
            vec![]
        };
        json!({"known":known,"readyTick":team.ink.net_ready,"actorId":actor.id,"anchors":anchors})
    }

    pub(in crate::seasons) fn pve_speed(&self, a: &Actor) -> u32 {
        if a.owner == crate::seasons::pve::OWNER
            && self
                .nets
                .as_ref()
                .is_some_and(|fields| fields.0.iter().any(|n| n.contains(self, a)))
        {
            SPEED
        } else {
            1000
        }
    }

    pub(in crate::seasons) fn visible_nets(&self, room: Hex, owner: &str) -> Vec<Value> {
        let Some(fields) = &self.nets else {
            return vec![];
        };
        let sees = self.point_spotter(owner);
        fields
            .0
            .iter()
            .filter(|n| n.room == room && sees(room, n.center))
            .map(|n| {
                let affected: Vec<_> = self
                    .combatants()
                    .filter(|a| {
                        a.owner == crate::seasons::pve::OWNER
                            && n.contains(self, a)
                            && sees(room, a.hall_position())
                    })
                    .map(|a| &a.id)
                    .collect();
                json!({"id":n.id,"center":n.center,"radius":RADIUS,"polygon":n.polygon,
                "startTick":n.start,"untilTick":n.end(),"affected":affected})
            })
            .collect()
    }
}
