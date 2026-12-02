use super::super::{
    asset::{Point, Slot, TowerMap},
    identity,
};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

pub const SOURCE: &str = include_str!("../../../../shared/tower-map/fixture-well-trial.json");

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    pub endpoint_id: String,
    pub floor_id: String,
    pub room_id: String,
    pub surface_id: String,
    pub point: Point,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub id: String,
    pub from: Point,
    pub to: Point,
    pub support_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub floor_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width_mm: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thickness_mm: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connector {
    pub id: String,
    pub kind: String,
    pub from: Endpoint,
    pub to: Endpoint,
    pub open: bool,
    pub direction: String,
    pub path: Vec<Segment>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownSlot {
    pub id: String,
    pub kind: String,
    pub floor_id: String,
    pub room_id: String,
    pub surface_id: String,
    pub point: Point,
    pub name: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prop {
    pub prop_id: &'static str,
    pub asset_ref: &'static str,
    pub point: Point,
    pub surface_id: &'static str,
    pub orientation: i64,
    pub emitter_socket: Point,
    pub radius_mm: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrialGeometry {
    pub known_geometry: TowerMap,
    pub connectors: Vec<Connector>,
    pub known_slots: Vec<KnownSlot>,
    pub light_blocker_ids: Vec<String>,
    #[serde(skip)]
    pub prop: Prop,
    #[serde(skip)]
    pub hash: String,
}

pub fn point(x: i64, y: i64, z: i64) -> Point {
    Point { x, y, z }
}

pub fn slot_endpoint(slot: &KnownSlot) -> Endpoint {
    Endpoint {
        endpoint_id: slot.id.clone(),
        floor_id: slot.floor_id.clone(),
        room_id: slot.room_id.clone(),
        surface_id: slot.surface_id.clone(),
        point: slot.point.clone(),
    }
}

const CONNECTORS: [(&str, &str, &str); 5] = [
    ("stairs-west", "W0", "W1"),
    ("stairs-east", "E1", "E2"),
    ("bridge-west", "BW-ring", "BW-bridge"),
    ("bridge-east", "BE-bridge", "BE-ring"),
    ("lift", "lift-F0", "lift-F2"),
];

impl TrialGeometry {
    fn load() -> Result<Self, String> {
        let map = TowerMap::decode(SOURCE)?;
        let known_slots: Vec<_> = map.slots.iter().map(|s| known_slot(&map, s)).collect();
        let connectors = CONNECTORS
            .iter()
            .map(|&(id, from, to)| {
                let portal = map.portals.iter().find(|p| p.id == id).ok_or(id)?;
                let slot = |id| {
                    known_slots
                        .iter()
                        .find(|s| s.id == id)
                        .map(slot_endpoint)
                        .ok_or(id)
                };
                let from = slot(from)?;
                let to = slot(to)?;
                let a = &from.point;
                let b = &to.point;
                let mut path = Vec::new();
                let mut add =
                    |p: Point, q: Point, support: &str, floor: Option<&str>, ramp: bool| {
                        path.push(Segment {
                            id: format!("{id}/{}", path.len()),
                            from: p,
                            to: q,
                            support_id: support.into(),
                            floor_id: floor.map(str::to_owned),
                            width_mm: ramp.then_some(2000),
                            thickness_mm: ramp.then_some(200),
                        });
                    };
                match portal.kind.as_str() {
                    "stairs" => {
                        let (start, rise, end) = (
                            point(a.x, 3500, a.z),
                            point(b.x, 11000, b.z),
                            point(b.x, 11500, b.z),
                        );
                        let support = format!("{id}/flight");
                        add(
                            a.clone(),
                            start.clone(),
                            &from.surface_id,
                            Some(&from.floor_id),
                            false,
                        );
                        add(start, rise.clone(), &support, None, true);
                        add(rise, end.clone(), &support, None, true);
                        add(end, b.clone(), &to.surface_id, Some(&to.floor_id), false);
                    }
                    "bridge" => {
                        let seam = point((a.x + b.x) / 2, a.y, a.z);
                        add(
                            a.clone(),
                            seam.clone(),
                            &from.surface_id,
                            Some(&from.floor_id),
                            false,
                        );
                        add(seam, b.clone(), &to.surface_id, Some(&to.floor_id), false);
                    }
                    "lift" => {}
                    _ => return Err("unregistered connector"),
                }
                Ok(Connector {
                    id: id.into(),
                    kind: portal.kind.clone(),
                    from,
                    to,
                    open: !path.is_empty(),
                    direction: portal.direction.clone(),
                    path,
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        let light_blocker_ids = map
            .surfaces
            .iter()
            .map(|s| s.id.clone())
            .chain(map.solids.iter().map(|s| s.id.clone()))
            .chain(
                connectors
                    .iter()
                    .flat_map(|c| c.path.iter())
                    .filter(|s| s.width_mm.is_some())
                    .map(|s| s.support_id.clone()),
            )
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect();
        let mut geometry = Self {
            known_geometry: map,
            connectors,
            known_slots,
            light_blocker_ids,
            prop: Prop {
                prop_id: "trial/lantern-01",
                asset_ref: "tower/bronze-lantern",
                point: point(14000, 17200, 4000),
                surface_id: "F1/bridge",
                orientation: 0,
                emitter_socket: point(0, 0, 1200),
                radius_mm: 7000,
            },
            hash: String::new(),
        };
        let mut asset = serde_json::to_value(&geometry).map_err(|e| e.to_string())?;
        let map = identity::canonical_bytes(&asset["knownGeometry"])?;
        asset["knownGeometry"] = serde_json::from_slice(&map).map_err(|e| e.to_string())?;
        asset["knownSlots"]
            .as_array_mut()
            .unwrap()
            .sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
        asset["placedProps"] = serde_json::json!([&geometry.prop]);
        asset["version"] = serde_json::json!("well-trial.v1");
        geometry.hash = identity::geometry_hash(&asset)?;
        geometry.validate()?;
        Ok(geometry)
    }
    pub fn slot(&self, id: &str) -> Option<&KnownSlot> {
        self.known_slots.iter().find(|s| s.id == id)
    }
}

fn known_slot(map: &TowerMap, s: &Slot) -> KnownSlot {
    KnownSlot {
        id: s.id.clone(),
        kind: s.kind.clone(),
        floor_id: map
            .surfaces
            .iter()
            .find(|v| v.id == s.surface_id)
            .unwrap()
            .floor_id
            .clone(),
        room_id: s.room_id.clone(),
        surface_id: s.surface_id.clone(),
        point: s.anchor_xyz.clone(),
        name: match s.id.as_str() {
            "spawn-west" => "西库",
            "W0" => "西梯脚",
            "W1" => "西梯台",
            "BW-ring" | "BW-bridge" => "西桥口",
            "BE-ring" | "BE-bridge" => "东桥口",
            "E1" => "东梯脚",
            "E2" => "东梯台",
            "bridge-center" => "桥心取签",
            "objective" => "顶层书台",
            _ => "升降机未开放",
        },
    }
}

pub fn held_trial() -> &'static TrialGeometry {
    static TRIAL: OnceLock<TrialGeometry> = OnceLock::new();
    TRIAL.get_or_init(|| TrialGeometry::load().expect("valid embedded trial map"))
}
