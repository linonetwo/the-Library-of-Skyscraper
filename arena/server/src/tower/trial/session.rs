use super::{
    geometry::{Endpoint, Prop, Segment, TrialGeometry, point},
    navigation::Step,
};
use crate::tower::asset::Point;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const SCHEMA: &str = "towerTrial.v1";
pub const ACTOR_ID: &str = "walker";
const MAX_OPERATIONS: u64 = 4096;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Operation {
    MoveTo {
        client_command_id: String,
        actor_id: String,
        slot_id: String,
    },
    Interact {
        client_command_id: String,
        actor_id: String,
        slot_id: String,
    },
    SetLampEnabled {
        client_command_id: String,
        prop_id: String,
        enabled: bool,
    },
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    Fetch,
    Carry,
    Filed,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Travel {
    steps: Vec<Step>,
    cursor: usize,
    elapsed_ticks: u64,
    goal_slot: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrialSession {
    schema: String,
    pub id: String,
    pub owner_token: String,
    geometry_hash: String,
    standing_slot: String,
    route: Option<Travel>,
    tick: u64,
    op_index: u64,
    phase: Phase,
    lamp_enabled: bool,
    accepted: BTreeMap<String, Operation>,
}

impl TrialSession {
    pub fn new(id: String, owner_token: String, geometry: &TrialGeometry) -> Self {
        Self {
            schema: SCHEMA.into(),
            id,
            owner_token,
            geometry_hash: geometry.hash.clone(),
            standing_slot: "spawn-west".into(),
            route: None,
            tick: 0,
            op_index: 0,
            phase: Phase::Fetch,
            lamp_enabled: true,
            accepted: BTreeMap::new(),
        }
    }

    pub fn validate(&self, geometry: &TrialGeometry) -> Result<(), String> {
        if self.schema != SCHEMA || self.geometry_hash != geometry.hash {
            return Err("tower checkpoint requires its matching geometry version".into());
        }
        if self.op_index != self.accepted.len() as u64 || self.op_index > MAX_OPERATIONS {
            return Err("invalid tower checkpoint operation index".into());
        }
        let standing = geometry
            .slot(&self.standing_slot)
            .ok_or("unknown standing slot")?;
        if let Some(route) = &self.route {
            let goal = geometry
                .slot(&route.goal_slot)
                .ok_or("unknown route goal")?;
            let saved = serde_json::to_value(&route.steps).map_err(|e| e.to_string())?;
            let expected =
                serde_json::to_value(geometry.route(&standing.surface_id, &standing.point, goal))
                    .map_err(|e| e.to_string())?;
            if saved != expected
                || route
                    .steps
                    .get(route.cursor)
                    .is_none_or(|s| route.elapsed_ticks >= s.ticks())
            {
                return Err("invalid tower checkpoint route".into());
            }
        }
        Ok(())
    }

    /// Returns true only for a newly accepted operation. Rejections and
    /// retries leave the actor, task, command sequence and lamp untouched.
    pub fn apply(
        &mut self,
        operation: Operation,
        geometry: &TrialGeometry,
    ) -> Result<bool, &'static str> {
        let command_id = match &operation {
            Operation::MoveTo {
                client_command_id, ..
            }
            | Operation::Interact {
                client_command_id, ..
            }
            | Operation::SetLampEnabled {
                client_command_id, ..
            } => client_command_id,
        };
        if command_id.is_empty() || command_id.len() > 96 {
            return Err("invalid client command id");
        }
        if let Some(previous) = self.accepted.get(command_id) {
            return if previous == &operation {
                Ok(false)
            } else {
                Err("client command id already used")
            };
        }
        if self.op_index == MAX_OPERATIONS {
            return Err("trial operation limit reached");
        }
        match &operation {
            Operation::MoveTo {
                actor_id, slot_id, ..
            } => {
                if actor_id != ACTOR_ID {
                    return Err("unknown actor");
                }
                if self.route.is_some() {
                    return Err("actor in transit");
                }
                let goal = geometry
                    .slot(slot_id)
                    .filter(|s| s.kind != "closed")
                    .ok_or("unknown or closed slot")?;
                let start = geometry
                    .slot(&self.standing_slot)
                    .expect("valid standing slot");
                let steps = geometry
                    .route(&start.surface_id, &start.point, goal)
                    .ok_or("no supported route")?;
                if !steps.is_empty() {
                    self.route = Some(Travel {
                        steps,
                        cursor: 0,
                        elapsed_ticks: 0,
                        goal_slot: slot_id.clone(),
                    });
                }
            }
            Operation::Interact {
                actor_id, slot_id, ..
            } => {
                if actor_id != ACTOR_ID {
                    return Err("unknown actor");
                }
                if self.route.is_some() {
                    return Err("actor in transit");
                }
                if slot_id != &self.standing_slot {
                    return Err("actor must stand at the objective slot");
                }
                self.phase = match (slot_id.as_str(), self.phase) {
                    ("bridge-center", Phase::Fetch) => Phase::Carry,
                    ("objective", Phase::Carry) => Phase::Filed,
                    _ => return Err("objective cannot be used in this task phase"),
                };
            }
            Operation::SetLampEnabled {
                prop_id, enabled, ..
            } => {
                if prop_id != geometry.prop.prop_id {
                    return Err("unknown lamp");
                }
                self.lamp_enabled = *enabled;
            }
        }
        self.op_index += 1;
        self.accepted.insert(command_id.clone(), operation);
        Ok(true)
    }

    pub fn is_moving(&self) -> bool {
        self.route.is_some()
    }

    /// Each active clock step advances along one supported segment. Keep call
    /// boundaries deterministic through persistence; idle sessions have no tick debt.
    pub fn advance(&mut self) -> bool {
        let Some(route) = &mut self.route else {
            return false;
        };
        self.tick += 1;
        route.elapsed_ticks += 1;
        if route.elapsed_ticks >= route.steps[route.cursor].ticks() {
            route.cursor += 1;
            route.elapsed_ticks = 0;
            if route.cursor == route.steps.len() {
                self.standing_slot = route.goal_slot.clone();
                self.route = None;
            }
        }
        true
    }

    pub fn snapshot(&self, geometry: &TrialGeometry) -> serde_json::Value {
        let pose = if let Some(route) = &self.route {
            let step = &route.steps[route.cursor];
            let duration = step.ticks();
            let a = &step.segment.from;
            let b = &step.segment.to;
            let interp = |a, b| a + (b - a) * route.elapsed_ticks as i64 / duration as i64;
            let connector = step
                .connector_id
                .as_deref()
                .and_then(|id| geometry.connectors.iter().find(|c| c.id == id));
            let endpoint = |id: Option<&str>| {
                let c = connector?;
                [&c.from, &c.to]
                    .into_iter()
                    .find(|endpoint| Some(endpoint.endpoint_id.as_str()) == id)
            };
            let from_endpoint = endpoint(step.from_endpoint.as_deref());
            let to_endpoint = endpoint(step.to_endpoint.as_deref());
            Pose::Transit {
                point: point(interp(a.x, b.x), interp(a.y, b.y), interp(a.z, b.z)),
                segment_id: &step.segment.id,
                support_id: &step.segment.support_id,
                connector_id: step.connector_id.as_deref(),
                from_endpoint,
                to_endpoint,
                path_cursor: route.cursor,
                elapsed_ticks: route.elapsed_ticks,
                total_ticks: duration,
                segment: &step.segment,
            }
        } else {
            let s = geometry
                .slot(&self.standing_slot)
                .expect("valid standing slot");
            Pose::Standing {
                point: &s.point,
                room_id: &s.room_id,
                floor_id: &s.floor_id,
                surface_id: &s.surface_id,
                slot_id: &s.id,
            }
        };
        #[derive(Serialize)]
        struct Placed<'a> {
            #[serde(flatten)]
            registration: &'a Prop,
            enabled: bool,
        }
        serde_json::json!({
            "schema": SCHEMA,
            "mapInstanceId": format!("trial:{}:{}", self.id, self.geometry_hash),
            "geometryHash": self.geometry_hash,
            "viewScope": "owner-trial",
            "tick": self.tick,
            "opIndex": self.op_index,
            "knownGeometry": geometry.known_geometry,
            "connectors": geometry.connectors,
            "knownSlots": geometry.known_slots,
            "lightBlockerIds": geometry.light_blocker_ids,
            "placedProps": [Placed { registration: &geometry.prop, enabled: self.lamp_enabled }],
            "actors": [{"id": ACTOR_ID, "pose": pose}],
            "task": {"phase": self.phase},
        })
    }
}

#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Pose<'a> {
    Standing {
        point: &'a Point,
        room_id: &'a str,
        floor_id: &'a str,
        surface_id: &'a str,
        slot_id: &'a str,
    },
    Transit {
        point: Point,
        segment_id: &'a str,
        support_id: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        connector_id: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        from_endpoint: Option<&'a Endpoint>,
        #[serde(skip_serializing_if = "Option::is_none")]
        to_endpoint: Option<&'a Endpoint>,
        path_cursor: usize,
        elapsed_ticks: u64,
        total_ticks: u64,
        segment: &'a Segment,
    },
}
