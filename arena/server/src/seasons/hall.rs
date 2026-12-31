//! A strategic hex is the address of a hall, not a metre-sized floor tile.
//! Freeze the editor's recipe in the world. Sample only the requested address.
use super::{hex::Hex, world::World};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use skyscraper_arena_server::{atrium as a, pcg};
use std::io;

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
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            recipe: serde_json::from_str(include_str!("../../../shared/pcg-default.json")).unwrap(),
            seed: None,
            fill: 4,
        }
    }
}

impl Layout {
    pub fn configured() -> io::Result<Self> {
        let Some(file) = std::env::var_os("ARENA_SEASON_LAYOUT") else {
            return Ok(Self::default());
        };
        let layout: Self = serde_json::from_slice(&std::fs::read(file)?)?;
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

impl World {
    pub(super) fn hall(&self, id: Hex, owner: &str) -> Value {
        let stamp = serde_json::to_vec(&(
            &self.layout,
            id,
            self.layout.seed.is_none().then_some(self.season.opens_at),
        ))
        .unwrap();
        let digest = Sha256::digest(stamp);
        let mut furniture = Vec::new();
        let mut floors = Vec::new();
        for floor in 0..3 {
            let room = self.layout.floor(id, floor, self.season.opens_at).unwrap();
            furnishing::place(
                &mut furniture,
                &room,
                floor,
                self.layout.fill,
                digest[floor as usize],
            );
            floors.push(json!({"floor": floor, "kind": room.kind, "zone": room.zone,
                "floorHalfSize": room.floor_half_size}));
        }
        let rect = |r: a::Rect| json!({"x":r.x,"y":r.y});
        let spotted = self.spotter(owner);
        let actors: Vec<_> = self
            .actors
            .values()
            .filter(|actor| actor.hp > 0 && actor.room_id == id && spotted(actor))
            .map(|actor| {
                let p = actor.hall_position();
                json!({
                    "id":actor.id, "owner":actor.owner, "role":actor.role,
                    "hp":actor.hp, "state":actor.state, "x":p.x, "y":p.y, "z":p.z,
                    "surface":walk::surface(p)
                })
            })
            .collect();
        json!({
            "roomId":id, "tick":self.tick, "version":"atrium-v1", "layoutId":format!("{digest:x}"),
            "width":a::WIDTH, "depth":a::DEPTH, "storey":a::STOREY,
            "well":rect(a::WELL), "bridge":rect(a::BRIDGE),
            "stairs":a::STAIRS.map(rect), "vent":rect(a::VENT),
            "floors":floors, "furniture":furniture, "actors":actors,
            "events":self.impacts.view(self, id, owner),
            "casts":self.spell_view(id,owner)
        })
    }
}
