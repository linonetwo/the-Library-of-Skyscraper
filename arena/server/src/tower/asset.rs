//! The reviewed #213 v1 horizontal/box subset. Integers are JS-safe millimetres.
use serde::{Deserialize, Serialize};

macro_rules! wire {
    ($name:ident { $($(#[$attr:meta])* $field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, Deserialize, Serialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        pub struct $name { $($(#[$attr])* pub $field: $ty),* }
    };
}
wire!(Point {
    x: i64,
    y: i64,
    z: i64
});
wire!(Run {
    v: i64,
    u_min: i64,
    u_max: i64
});
wire!(Cell { u: i64, v: i64 });
wire!(Floor {
    id: String,
    datum_z: i64,
    name: String
});
wire!(Zone { id: String, theme: String, floor_ids: Vec<String>, volume_ids: Vec<String>, objective_refs: Vec<String> });
wire!(Region { id: String, floor_id: String, zone_id: String, room_ids: Vec<String> });
wire!(Room { id: String, floor_id: String, region_id: String, zone_id: String, footprint_runs: Vec<Run>, entrance_refs: Vec<String> });
wire!(Volume { id: String, zone_id: String, z_min: i64, z_max: i64, footprint_runs: Vec<Run>, kind: String });
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Plane {
    Horizontal { z: i64 },
}
impl Plane {
    pub fn z(&self) -> i64 {
        match self {
            Self::Horizontal { z } => *z,
        }
    }
}
wire!(Surface { id: String, room_id: String, floor_id: String, cells_or_strip: Vec<Run>, plane: Plane, thickness: i64, material: String, walk_mask: u32, sight_mask: u32 });
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Shape {
    Box {
        #[serde(rename = "xMin")]
        x_min: i64,
        #[serde(rename = "xMax")]
        x_max: i64,
        #[serde(rename = "yMin")]
        y_min: i64,
        #[serde(rename = "yMax")]
        y_max: i64,
    },
}
wire!(ZRange { min: i64, max: i64 });
wire!(Solid {
    id: String,
    shape: Shape,
    z_range: ZRange,
    move_mask: u32,
    sight_mask: u32,
    visual_ref: String
});
wire!(Endpoint { room_id: String, surface_id: String, edge_cells: Vec<Cell>, #[serde(rename="anchorXYZ")] anchor_xyz: Point });
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Portal {
    pub id: String,
    pub kind: String,
    pub from: Endpoint,
    pub to: Endpoint,
    pub direction: String,
    pub travel_profile: String,
    pub boundary: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gate_ref: Option<String>,
}
wire!(Slot {
    id: String,
    room_id: String,
    surface_id: String,
    #[serde(rename = "anchorXYZ")]
    anchor_xyz: Point,
    kind: String
});
wire!(SpawnSeat { id: String, home_room_id: String, slot_refs: Vec<String> });
wire!(Marker {
    id: String,
    point: Point,
    surface_id: String
});
wire!(TowerMap {
    map_schema_version: u32, id: String, floors: Vec<Floor>, zones: Vec<Zone>,
    regions: Vec<Region>, rooms: Vec<Room>, volumes: Vec<Volume>, surfaces: Vec<Surface>,
    solids: Vec<Solid>, portals: Vec<Portal>, slots: Vec<Slot>, spawn_seats: Vec<SpawnSeat>, markers: Vec<Marker>
});
impl TowerMap {
    pub fn decode(source: &str) -> Result<Self, String> {
        let map: Self = serde_json::from_str(source).map_err(|e| e.to_string())?;
        if map.map_schema_version != 1 {
            return Err("unsupported tower map schema".into());
        }
        super::identity::canonical_bytes(&serde_json::to_value(&map).map_err(|e| e.to_string())?)?;
        map.validate_refs()?;
        Ok(map)
    }
    pub fn supports(&self, surface_id: &str, room_id: &str, p: &Point) -> bool {
        self.surfaces.iter().any(|s| {
            s.id == surface_id
                && s.room_id == room_id
                && s.walk_mask != 0
                && s.plane.z() == p.z
                && s.cells_or_strip.iter().any(|r| {
                    p.x >= r.u_min * 1000 - 500
                        && p.x < r.u_max * 1000 - 500
                        && p.y >= r.v * 1000 - 500
                        && p.y < r.v * 1000 + 500
                })
        })
    }
    fn validate_refs(&self) -> Result<(), String> {
        for s in &self.surfaces {
            if s.thickness <= 0
                || !self
                    .rooms
                    .iter()
                    .any(|r| r.id == s.room_id && r.floor_id == s.floor_id)
            {
                return Err(format!("invalid surface {}", s.id));
            }
            if s.cells_or_strip.iter().any(|r| r.u_min >= r.u_max) {
                return Err(format!("empty run in {}", s.id));
            }
        }
        for p in &self.portals {
            for e in [&p.from, &p.to] {
                if !self.supports(&e.surface_id, &e.room_id, &e.anchor_xyz) {
                    return Err(format!("unsupported portal {}", p.id));
                }
            }
        }
        for slot in &self.slots {
            if !self.supports(&slot.surface_id, &slot.room_id, &slot.anchor_xyz) {
                return Err(format!("unsupported slot {}", slot.id));
            }
        }
        for marker in &self.markers {
            let surface = self
                .surfaces
                .iter()
                .find(|s| s.id == marker.surface_id)
                .ok_or("marker surface missing")?;
            if !self.supports(&surface.id, &surface.room_id, &marker.point) {
                return Err(format!("unsupported marker {}", marker.id));
            }
        }
        Ok(())
    }
}
