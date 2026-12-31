//! A strategic hex is the address of a hall, not a metre-sized floor tile.
//! Freeze the editor's recipe in the world. Sample only the requested address.
use super::{hex::Hex, world::World};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use skyscraper_arena_server::{atrium as a, pcg};
use std::{io, sync::Arc};

mod cache;
pub(super) use cache::Cache;
mod contact;
mod cover;
mod furnishing;
pub(super) mod impacts;
mod lines;
#[cfg(test)]
mod tests;
pub(super) mod walk;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Layout {
    recipe: pcg::Recipe,
    seed: Option<pcg::Seed>,
    fill: u8,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    screens: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    reading_desk: bool,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            recipe: serde_json::from_str(include_str!("../../../shared/pcg-default.json")).unwrap(),
            seed: None,
            fill: 4,
            screens: true,
            reading_desk: true,
        }
    }
}

impl Layout {
    pub fn legacy() -> Self {
        Self {
            screens: false,
            reading_desk: false,
            ..Self::default()
        }
    }

    pub fn configured() -> io::Result<Self> {
        let Some(file) = std::env::var_os("ARENA_SEASON_LAYOUT") else {
            return Ok(Self::default());
        };
        let mut layout: Self = serde_json::from_slice(&std::fs::read(file)?)?;
        layout.screens = true;
        layout.reading_desk = true;
        layout.floor(Hex(0, 0), 0, 0).map_err(io::Error::other)?;
        Ok(layout)
    }

    fn floor(&self, Hex(x, y): Hex, floor: u8, opens_at: u64) -> Result<pcg::Room, &'static str> {
        let request = pcg::Request {
            recipe: self.recipe.clone(),
            seed: self
                .seed
                .clone()
                .unwrap_or(pcg::Seed::Number(opens_at as u32)),
            floor,
            bounds: pcg::Bounds {
                x,
                y,
                width: 1,
                height: 1,
            },
        };
        Ok(request.generate()?.rooms.pop().unwrap())
    }
}

#[derive(Debug)]
struct Plan {
    digest: String,
    floors: Vec<Value>,
    furniture: Vec<Value>,
    screens: Vec<cover::Screen>,
}

impl World {
    fn build_plan(&self, id: Hex) -> Plan {
        let stamp = serde_json::to_vec(&(
            &self.layout,
            id,
            self.layout.seed.is_none().then_some(self.season.opens_at),
        ))
        .unwrap();
        let digest = Sha256::digest(stamp);
        let mut furniture = Vec::new();
        let mut floors = Vec::new();
        let mut screens = Vec::new();
        for floor in 0..3 {
            let room = self.layout.floor(id, floor, self.season.opens_at).unwrap();
            furnishing::place(
                &mut furniture,
                &room,
                floor,
                self.layout.fill,
                digest[floor as usize],
            );
            if floor == 1 && self.layout.screens && self.layout.fill > 0 {
                // A strategic reading room must still support research when
                // the decor generator selects a steam workshop on this floor.
                use super::sight::Kind;
                let reserved =
                    self.layout.reading_desk && matches!(self.kind(id), Kind::Shelf | Kind::Core);
                screens = cover::landings(&mut furniture, &room.kind, reserved);
            }
            floors.push(json!({"floor": floor, "kind": room.kind, "zone": room.zone,
                "floorHalfSize": room.floor_half_size}));
        }
        Plan {
            digest: format!("{digest:x}"),
            floors,
            furniture,
            screens,
        }
    }

    fn hall_plan(&self, id: Hex) -> Arc<Plan> {
        self.halls.get(id, || self.build_plan(id))
    }

    pub(super) fn bolt_layout(&self, room: Hex) -> String {
        self.hall_plan(room).digest.clone()
    }

    pub(super) fn archive_at(&self, id: Hex) -> Option<Value> {
        let plan = self.hall_plan(id);
        let shelf = plan
            .furniture
            .iter()
            .find(|item| item["cover"] == "hall:west" && item["kind"] == "Archive")?;
        Some(json!({"x":shelf["x"], "y":shelf["y"], "z":shelf["z"]}))
    }

    pub(super) fn hall(&self, id: Hex, owner: &str) -> Value {
        let plan = self.hall_plan(id);
        let rect = |r: a::Rect| json!({"x":r.x,"y":r.y});
        let spotted = self.spotter(owner);
        let actors: Vec<_> = self
            .combatants()
            .filter(|actor| actor.hp > 0 && actor.room_id == id && spotted(actor))
            .map(|actor| {
                let p = actor.hall_position();
                json!({
                    "id":actor.id, "owner":actor.owner, "role":actor.role,
                    "hp":actor.hp, "state":actor.state, "x":p.x, "y":p.y, "z":p.z,
                    "surface":walk::surface(p), "speedMilli":self.pve_speed(actor)
                })
            })
            .collect();
        let mut view = json!({
            "roomId":id, "tick":self.tick, "version":"atrium-v1", "layoutId":plan.digest,
            "width":a::WIDTH, "depth":a::DEPTH, "storey":a::STOREY,
            "well":rect(a::WELL), "bridge":rect(a::BRIDGE),
            "stairs":a::STAIRS.map(rect), "vent":rect(a::VENT),
            "floors":plan.floors, "furniture":plan.furniture, "actors":actors,
            "events":self.impacts.view(self, id, owner),
            "casts":self.spell_view(id,owner),"nets":self.visible_nets(id,owner)
        });
        if let Some(warning) = self
            .resource_pve
            .as_ref()
            .and_then(|p| p.warning(id, self.kind(id)))
        {
            view["pve"] = json!(warning);
        }
        view
    }
}
