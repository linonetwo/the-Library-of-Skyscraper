use crate::{Appearance, ReplayOperation, types::*};
use bevy_ecs::prelude::World;
use std::collections::BTreeMap;

pub struct Session {
    pub(crate) tower_binding: Option<crate::tower::binding::Binding>,
    pub simulation_version: u32,
    pub scenario_id: Option<crate::ScenarioId>,
    pub(crate) tactics: Option<crate::TacticalState>,
    pub scenario: Scenario,
    pub enemies: Vec<Enemy>,
    pub rule_runtime: BTreeMap<String, crate::script_state::RuleRuntimeState>,
    pub id: String,
    pub mode: Mode,
    pub seed: u64,
    pub tick: u64,
    pub paused: bool,
    pub players: BTreeMap<String, Player>,
    pub tokens: BTreeMap<String, String>,
    pub rooms: Vec<Room>,
    pub buildings: Vec<Building>,
    pub events: Vec<Event>,
    pub result: Option<ResultSummary>,
    pub scripts: BTreeMap<String, crate::PublishedScript>,
    pub(crate) script_versions: crate::RuleVersionCatalog,
    pub(crate) world: World,
    pub(crate) next_event: u64,
    pub(crate) manual_actions: BTreeMap<String, u64>,
    pub(crate) replay_operations: Vec<ReplayOperation>,
    pub(crate) replay_overflowed: bool,
}
impl Session {
    /// Historical v0.2 simulation, retained solely for replay compatibility.
    pub fn new_legacy(id: String, mode: Mode, seed: u64) -> Self {
        let mut session = Self::new(id, mode, seed);
        session.configure_replay_version(0);
        session
    }

    pub fn new(id: String, mode: Mode, seed: u64) -> Self {
        let names = [
            "归档中庭",
            "琥珀纸林",
            "星砂编目台",
            "遗失书库",
            "墨晶回廊",
            "月灯书架",
            "旧日索引",
        ];
        let kinds = [
            "base", "resource", "catalog", "ruins", "resource", "catalog", "ruins",
        ];
        let coords = [(0, 0), (1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)];
        let rooms = coords
            .iter()
            .enumerate()
            .map(|(i, (q, r))| Room {
                id: format!("room-{i}"),
                q: *q,
                r: *r,
                name: names[i].into(),
                kind: kinds[i].into(),
                resources: if kinds[i] == "resource" {
                    crate::scenario::number("initialResourceBase") as u32
                        + (seed % crate::scenario::number("initialResourceVariance")) as u32
                } else {
                    0
                },
                enemy_hp: if i == 3 {
                    crate::scenario::number("enemyHp") as u32
                } else {
                    0
                },
                owner: None,
            })
            .collect();
        Self {
            scenario: Scenario {
                remaining_ticks: crate::scenario::number("durationTicks"),
                ..Default::default()
            },
            enemies: vec![Enemy {
                last_moved_tick: 0,
                action_cue: None,
                impact_cue: None,
                motion_distance_milli: 0,
                last_move_direction: crate::action_runtime::default_direction(),
                id: "guardian-1".into(),
                room_id: "room-3".into(),
                hp: crate::scenario::number("enemyHp") as u32,
                max_hp: crate::scenario::number("enemyHp") as u32,
                world_position: crate::travel::center("room-3"),
                state: "guarding".into(),
                action_tick: 0,
                travel: None,
            }],
            rooms,
            ..Self::empty(id, mode, seed)
        }
    }

    pub(crate) fn empty(id: String, mode: Mode, seed: u64) -> Self {
        Self {
            tower_binding: None,
            simulation_version: 7,
            scenario_id: None,
            tactics: None,
            scenario: Scenario::default(),
            enemies: Vec::new(),
            id,
            mode,
            seed,
            tick: 0,
            paused: mode == Mode::Training,
            players: BTreeMap::new(),
            tokens: BTreeMap::new(),
            rooms: vec![],
            buildings: vec![],
            events: vec![],
            result: None,
            scripts: BTreeMap::new(),
            script_versions: BTreeMap::new(),
            rule_runtime: BTreeMap::new(),
            world: World::new(),
            next_event: 1,
            manual_actions: BTreeMap::new(),
            replay_operations: vec![],
            replay_overflowed: false,
        }
    }
    pub fn join(&mut self, token: String) -> Result<String, String> {
        let tower = self.tower_binding.as_ref();
        let capacity = if self.mode == Mode::Training {
            1
        } else {
            tower.map_or(4, |m| m.seat_count())
        };
        if self.players.len() >= capacity {
            return Err("session full".into());
        }
        if self.result.is_some() {
            return Err("session settled".into());
        }
        if tower.is_some() && (token.is_empty() || self.tokens.contains_key(&token)) {
            return Err("tower seat requires a distinct owner credential".into());
        }
        let spawns = tower.map(|m| m.spawns(self.players.len()));
        let tower_bound = spawns.is_some();
        let id = format!("p{}", self.players.len() + 1);
        self.players.insert(
            id.clone(),
            Player {
                id: id.clone(),
                name: format!("司书 {}", self.players.len() + 1),
                materials: if tower_bound {
                    0
                } else if self.simulation_version >= 3 {
                    crate::scenario::number("initialMaterials") as u32
                } else {
                    40
                },
                score: 0,
                rule: Rule {
                    preset: "gather".into(),
                    retreat_hp: if self.simulation_version >= 3 {
                        crate::scenario::number("retreatHp") as u32
                    } else {
                        30
                    },
                },
                script: None,
            },
        );
        self.tokens.insert(token, id.clone());
        for (index, role) in crate::tower::binding::ROLES.into_iter().enumerate() {
            let spawn = spawns.as_ref().map(|s| s[index].clone());
            self.world.spawn(Actor {
                world_height_milli: spawn
                    .as_ref()
                    .map(|p| p.point.z)
                    .or_else(|| (self.simulation_version >= 7).then_some(0)),
                tower_spawn: spawn.clone(),
                locomotion: None,
                last_moved_tick: 0,
                pending_delivery: false,
                action_cue: None,
                impact_cue: None,
                motion_distance_milli: 0,
                last_move_direction: crate::action_runtime::default_direction(),
                id: format!("{id}-{role}"),
                owner: id.clone(),
                role: role.into(),
                room_id: spawn
                    .as_ref()
                    .map_or_else(|| "room-0".into(), |p| p.room_id.clone()),
                hp: crate::scenario::number("actorHp") as u32,
                max_hp: crate::scenario::number("actorHp") as u32,
                state: "idle".into(),
                cargo: 0,
                cargo_capacity: if role == "gatherer" {
                    crate::scenario::number("gathererCapacity") as u32
                } else {
                    crate::scenario::number("actorCapacity") as u32
                },
                appearance: Appearance::for_role(role),
                world_position: if let Some(p) = spawn {
                    Position {
                        x: p.point.x as f64 / 1000.0,
                        y: p.point.y as f64 / 1000.0,
                    }
                } else if self.simulation_version >= 3 {
                    crate::travel::slot("room-0", role, &id)
                } else {
                    Position::default()
                },
                travel: None,
                task: None,
                action_tick: 0,
                retreating: false,
            });
        }
        if !tower_bound && self.simulation_version >= 3 {
            for kind in ["core", "warehouse"] {
                self.buildings.push(Building {
                    world_position: crate::travel::build_anchor("room-0", kind),
                    id: format!("{id}-base-{kind}"),
                    owner: id.clone(),
                    room_id: "room-0".into(),
                    kind: kind.into(),
                    hp: crate::scenario::number("actorHp") as u32,
                    max_hp: crate::scenario::number("actorHp") as u32,
                    construction_ticks: 0,
                    required_ticks: 0,
                });
            }
        }
        if !tower_bound && self.simulation_version >= 8 {
            self.join_tactics(&id);
        }
        if tower_bound {
            self.event("join", format!("{id} 的三人小队抵达出生室"), Some(&id));
        } else {
            self.event("join", format!("{id} 的三人小队抵达中庭"), Some(&id));
            self.record_operation(ReplayOperation::Join {
                player_id: id.clone(),
            });
        }
        Ok(id)
    }
    pub(crate) fn event(&mut self, kind: &str, message: String, player: Option<&str>) {
        self.events.push(Event {
            tactical: None,
            id: self.next_event,
            tick: self.tick,
            kind: kind.into(),
            message,
            player_id: player.map(str::to_owned),
        });
        self.next_event += 1;
        if self.events.len() > 100 {
            self.events.remove(0);
        }
    }
    pub fn snapshot(&mut self) -> Snapshot {
        let mut query = self.world.query::<&Actor>();
        let mut actors: Vec<_> = query.iter(&self.world).cloned().collect();
        actors.sort_by(|a, b| a.id.cmp(&b.id));
        if self.simulation_version < 3 {
            for a in &mut actors {
                a.world_position = crate::travel::center(&a.room_id);
            }
        }
        let tactics = self.tactical_snapshot(&actors);
        let tower = self.tower_binding.as_ref();
        Snapshot {
            map_instance_id: tower.map(|m| m.instance_id().to_owned()),
            scenario_id: self.scenario_id,
            tactics,
            simulation_version: self.simulation_version,
            map_version: if tower.is_some() {
                "tower-map-v1".into()
            } else if self.simulation_version >= 3 {
                crate::travel_map::world_map(self.simulation_version)["version"]
                    .as_str()
                    .unwrap()
                    .into()
            } else {
                String::new()
            },
            tick_duration_ms: if self.simulation_version >= 3 {
                crate::scenario::number("tickDurationMs") as u32
            } else {
                0
            },
            world_map: if tower.is_none() && self.simulation_version >= 3 {
                crate::travel_map::world_map(self.simulation_version).clone()
            } else {
                serde_json::Value::Null
            },
            scenario_config: if tower.is_none() && self.simulation_version >= 3 {
                self.scenario_config().clone()
            } else {
                serde_json::Value::Null
            },
            scenario: self.scenario.clone(),
            enemies: self.enemies.clone(),
            session_id: self.id.clone(),
            mode: self.mode,
            seed: if tower.is_some() { 0 } else { self.seed },
            tick: self.tick,
            paused: self.paused,
            phase: if tower.is_some() {
                "setup"
            } else if self.result.is_some() {
                "settled"
            } else {
                "running"
            }
            .into(),
            rooms: self.rooms.clone(),
            players: self.players.values().cloned().collect(),
            actors,
            buildings: self
                .buildings
                .iter()
                .cloned()
                .map(|mut b| {
                    if self.simulation_version < 3 {
                        b.world_position = crate::travel::center(&b.room_id);
                    }
                    b
                })
                .collect(),
            events: self.events.clone(),
            result: self.result.clone(),
        }
    }
}
