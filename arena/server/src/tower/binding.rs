//! Immutable generated-map registration and ordinary-session spawn binding.
use super::{
    asset::{Point, Shape, Slot, TowerMap},
    identity,
};
use crate::{Mode, Position, Session, Snapshot};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use uuid::Uuid;

pub(crate) const ROLES: [&str; 3] = ["scout", "gatherer", "guard"];
pub(crate) const SIMULATION_VERSION: u32 = 9;
pub(crate) const NOT_READY: &str = "tower session is awaiting tower gameplay integration";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MapIdentity {
    pub seed_hex: String,
    pub recipe_id: String,
    pub recipe_version: String,
    pub config_hash: String,
    pub rule_bundle_hashes: Vec<String>,
    pub prefab_set_hash: String,
    pub generator_build: String,
    pub prng_version: u32,
    pub map_schema_version: u32,
    pub attempt: u32,
    pub geometry_hash: String,
    pub appearance_pack_hash: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StandingSpawn {
    pub point: Point,
    pub floor_id: String,
    pub room_id: String,
    pub surface_id: String,
    pub slot_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Binding {
    source: TowerMap,
    identity: MapIdentity,
    map_instance_id: String,
}

impl Binding {
    pub fn validate(&self) -> Result<(), String> {
        if Uuid::parse_str(&self.map_instance_id).is_err() {
            return Err("invalid tower map instance ID".into());
        }
        let package = serde_json::to_string(&self.source).map_err(|e| e.to_string())?;
        // Use the same schema/reference checks as decoded map assets even
        // when a generator built the typed value directly.
        TowerMap::decode(&package)?;
        let hash = identity::geometry_hash(
            &serde_json::to_value(&self.source).map_err(|e| e.to_string())?,
        )?;
        if self.identity.map_schema_version != self.source.map_schema_version
            || self.identity.geometry_hash != hash
        {
            return Err("registered tower geometry does not match its identity".into());
        }
        if self.identity.seed_hex.len() != 16 || self.seed().is_none() {
            return Err("expected a 16-character tower seed".into());
        }
        if !(2..=4).contains(&self.source.spawn_seats.len()) {
            return Err("tower match requires 2–4 registered spawn seats".into());
        }
        // The remaining reference constraints concern seating specifically;
        // a valid depiction (such as the study) need not be a playable map.
        let mut homes = BTreeSet::new();
        let mut anchors: Vec<&Point> = Vec::new();
        for seat in &self.source.spawn_seats {
            if !homes.insert(&seat.home_room_id) {
                return Err("tower spawn seats must declare distinct home rooms".into());
            }
            if seat.slot_refs.len() != ROLES.len() {
                return Err(format!(
                    "tower seat {} must have three spawn slots",
                    seat.id
                ));
            }
            for id in &seat.slot_refs {
                let slot = self
                    .source
                    .slots
                    .iter()
                    .find(|s| s.id == *id)
                    .ok_or_else(|| format!("unknown tower spawn slot {id}"))?;
                if slot.room_id != seat.home_room_id
                    || slot.kind != "spawn"
                    || !self.clear_spawn(slot)
                {
                    return Err(format!("illegal tower spawn slot {id}"));
                }
                let point = &slot.anchor_xyz;
                if anchors.iter().any(|p| {
                    p.z.abs_diff(point.z) < 1700
                        && p.x.abs_diff(point.x) < 600
                        && p.y.abs_diff(point.y) < 600
                }) {
                    return Err(format!("overlapping tower spawn slot {id}"));
                }
                anchors.push(point);
            }
        }
        Ok(())
    }

    pub fn validate_snapshot(&self, s: &Snapshot) -> Result<(), String> {
        if s.map_instance_id.as_deref() != Some(self.instance_id())
            || s.simulation_version != SIMULATION_VERSION
            || s.phase != "setup"
            || !s.paused
            || !s.rooms.is_empty()
            || !s.buildings.is_empty()
            || !s.enemies.is_empty()
            || s.result.is_some()
            || s.tactics.is_some()
            || !s.world_map.is_null()
            || s.tick != 0
            || s.players.len() > self.seat_count()
            || s.actors.len() != s.players.len() * ROLES.len()
        {
            return Err("invalid tower setup snapshot".into());
        }
        for (i, player) in s.players.iter().enumerate() {
            if player.id != format!("p{}", i + 1) {
                return Err("invalid tower spawn owner".into());
            }
            for (role, expected) in ROLES.into_iter().zip(self.spawns(i)) {
                let Some(a) = s
                    .actors
                    .iter()
                    .find(|a| a.id == format!("{}-{role}", player.id))
                else {
                    return Err("missing tower spawn actor".into());
                };
                if a.role != role
                    || a.owner != player.id
                    || a.room_id != expected.room_id
                    || a.world_height_milli != Some(expected.point.z)
                    || a.world_position
                        != (Position {
                            x: expected.point.x as f64 / 1000.0,
                            y: expected.point.y as f64 / 1000.0,
                        })
                    || a.tower_spawn.as_ref().is_none_or(|p| {
                        p.slot_id != expected.slot_id
                            || p.room_id != expected.room_id
                            || p.floor_id != expected.floor_id
                            || p.surface_id != expected.surface_id
                            || (p.point.x, p.point.y, p.point.z)
                                != (expected.point.x, expected.point.y, expected.point.z)
                    })
                {
                    return Err("tower actor does not match its registered spawn".into());
                }
            }
        }
        Ok(())
    }

    fn clear_spawn(&self, slot: &Slot) -> bool {
        let p = &slot.anchor_xyz;
        let Some(surface) = self
            .source
            .surfaces
            .iter()
            .find(|s| s.id == slot.surface_id)
        else {
            return false;
        };
        // Test the footprint over the union of support runs, including seams.
        let lo = |n: i64| (n - 300 + 500).div_euclid(1000);
        let hi = |n: i64| (n + 299 + 500).div_euclid(1000);
        if !(lo(p.y)..=hi(p.y)).all(|v| {
            (lo(p.x)..=hi(p.x)).all(|u| {
                surface
                    .cells_or_strip
                    .iter()
                    .any(|r| r.v == v && (r.u_min..r.u_max).contains(&u))
            })
        }) {
            return false;
        }
        let hit = |x0, x1, y0, y1, z0, z1| {
            p.x + 300 > x0
                && p.x - 300 < x1
                && p.y + 300 > y0
                && p.y - 300 < y1
                && p.z + 1700 > z0
                && p.z < z1
        };
        !self.source.solids.iter().any(|s| {
            let Shape::Box {
                x_min,
                x_max,
                y_min,
                y_max,
            } = s.shape;
            s.move_mask != 0 && hit(x_min, x_max, y_min, y_max, s.z_range.min, s.z_range.max)
        }) && !self.source.surfaces.iter().any(|s| {
            let z = s.plane.z();
            s.cells_or_strip.iter().any(|r| {
                hit(
                    r.u_min * 1000 - 500,
                    r.u_max * 1000 - 500,
                    r.v * 1000 - 500,
                    r.v * 1000 + 500,
                    z - s.thickness,
                    z,
                )
            })
        })
    }

    pub fn seed(&self) -> Option<u64> {
        u64::from_str_radix(&self.identity.seed_hex, 16).ok()
    }
    pub fn instance_id(&self) -> &str {
        &self.map_instance_id
    }
    pub fn seat_count(&self) -> usize {
        self.source.spawn_seats.len()
    }
    pub fn spawns(&self, seat_index: usize) -> Vec<StandingSpawn> {
        let mut seats: Vec<_> = self.source.spawn_seats.iter().collect();
        seats.sort_by(|a, b| a.id.cmp(&b.id));
        let mut refs = seats[seat_index].slot_refs.clone();
        // Canonical v1 sorts slotRefs, so their source order is not semantic.
        refs.sort();
        refs.iter()
            .map(|id| {
                let s = self
                    .source
                    .slots
                    .iter()
                    .find(|s| s.id == *id)
                    .expect("validated spawn slot");
                let surface = self
                    .source
                    .surfaces
                    .iter()
                    .find(|v| v.id == s.surface_id)
                    .expect("validated spawn surface");
                StandingSpawn {
                    point: s.anchor_xyz.clone(),
                    floor_id: surface.floor_id.clone(),
                    room_id: s.room_id.clone(),
                    surface_id: s.surface_id.clone(),
                    slot_id: s.id.clone(),
                }
            })
            .collect()
    }
}

impl Session {
    /// Bind an already generated package before admitting owners. No legacy
    /// scenario data or gameplay can run against this pre-game binding.
    pub fn new_tower_bound(
        id: String,
        mode: Mode,
        source: TowerMap,
        identity: MapIdentity,
    ) -> Result<Self, String> {
        let map = Binding {
            source,
            identity,
            map_instance_id: Uuid::new_v4().to_string(),
        };
        map.validate()?;
        let mut session = Self::empty(id, mode, map.seed().unwrap());
        session.simulation_version = SIMULATION_VERSION;
        session.paused = true;
        session.tower_binding = Some(map);
        Ok(session)
    }

    /// Internal authority lookups. Neither the private seed nor the complete
    /// immutable asset is carried by a tower Session snapshot.
    pub fn tower_map(&self) -> Option<(&TowerMap, &MapIdentity)> {
        self.tower_binding
            .as_ref()
            .map(|m| (&m.source, &m.identity))
    }
}
