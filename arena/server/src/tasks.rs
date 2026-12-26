use crate::{Actor, ActorTask, Session};
use bevy_ecs::prelude::Entity;

fn preset_plan<'a>(
    actors: impl Iterator<Item = (Entity, &'a Actor)>,
    owner: &str,
    preset: &str,
) -> Vec<(Entity, ActorTask)> {
    let template = &crate::scenario::config()["presetTasks"][preset];
    let mut eligible: Vec<_> = actors
        .filter(|(_, a)| a.owner == owner && a.hp > 0)
        .collect();
    eligible.sort_by_key(|(_, a)| &a.id);
    eligible
        .into_iter()
        .map(|(entity, actor)| {
            let t = &template[&actor.role];
            let task = ActorTask {
                kind: t["kind"].as_str().unwrap().into(),
                target: t["target"].as_str().unwrap().into(),
                building_kind: t["buildingKind"].as_str().map(str::to_owned),
                stage: "queued".into(),
                stage_started_tick: 0,
                blocked_reason: None,
            };
            (entity, task)
        })
        .collect()
}

impl Session {
    /// Commit work phases after travel, combat and scenario resolution. A tick's
    /// intermediate task branches cannot restart a continuous work animation.
    pub(crate) fn commit_task_stages(
        &mut self,
        previous: Vec<(bevy_ecs::prelude::Entity, Option<crate::ActorTask>)>,
    ) {
        for (entity, old) in previous {
            let mut a = self.world.get_mut::<Actor>(entity).unwrap();
            let working = crate::scenario::catalog_working(&a, &self.buildings, &self.enemies);
            let catalog_complete = self.buildings.iter().any(|b| {
                b.owner == a.owner
                    && b.room_id == a.room_id
                    && b.kind == "catalog"
                    && b.hp > 0
                    && b.construction_ticks >= b.required_ticks
            });
            if let Some(task) = &mut a.task {
                if self.simulation_version >= 4 {
                    let completed_catalog = catalog_complete
                        && task.kind == "build"
                        && task.building_kind.as_deref() == Some("catalog");
                    if task.kind == "guard"
                        && ["guarding", "cataloging"].contains(&task.stage.as_str())
                    {
                        task.stage = if working { "cataloging" } else { "guarding" }.into();
                    } else if completed_catalog
                        && ["construction", "completed", "cataloging"]
                            .contains(&task.stage.as_str())
                    {
                        task.stage = if working { "cataloging" } else { "completed" }.into();
                    }
                }
                crate::action_runtime::commit_stage(&old, task, self.tick, self.simulation_version);
            }
        }
    }

    pub(crate) fn apply_preset(&mut self, owner: &str) {
        if self.simulation_version < 3 || self.players[owner].script.is_some() {
            return;
        }
        let mut actors = self.world.query::<(Entity, &Actor)>();
        let plan = preset_plan(
            actors.iter(&self.world),
            owner,
            &self.players[owner].rule.preset,
        );
        for (e, task) in plan {
            let mut a = self.world.get_mut::<Actor>(e).unwrap();
            crate::action_runtime::assign_task(
                &mut a.task,
                task,
                self.tick,
                self.simulation_version,
            );
        }
    }
    pub(crate) fn deposit_anchor(&self, owner: &str, room: &str) -> Option<crate::Position> {
        self.buildings
            .iter()
            .find(|b| {
                b.owner == owner
                    && b.room_id == room
                    && b.kind == "warehouse"
                    && b.hp > 0
                    && b.construction_ticks >= b.required_ticks
            })
            .map(|b| b.world_position)
    }

    pub(crate) fn deposit(&mut self, a: &mut Actor) -> Result<(), String> {
        if a.travel.is_some() || a.cargo == 0 || !self.deposit_room(&a.owner, &a.room_id) {
            return Err("deposit requires cargo at a completed owned warehouse".into());
        }
        let anchor = self
            .deposit_anchor(&a.owner, &a.room_id)
            .ok_or("no completed warehouse")?;
        if crate::travel::distance(a.world_position, anchor) > 1500 {
            return Err("approach warehouse within 1.5 tiles before depositing".into());
        }
        let amount = a.cargo;
        self.players.get_mut(&a.owner).unwrap().materials += amount;
        self.scenario.report.materials_delivered += amount;
        a.cargo = 0;
        a.state = "delivering".into();
        crate::action_runtime::action(
            &mut a.action_cue,
            crate::ActionCue::new("deliver", self.tick, 2, Some(anchor)).unwrap(),
            self.simulation_version,
        );
        self.event(
            "deliver",
            format!("{} 入库 {amount} 建材", a.id),
            Some(&a.owner),
        );
        Ok(())
    }
    fn delivery_tick(&mut self, a: &mut Actor) -> bool {
        let Some(anchor) = self.deposit_anchor(&a.owner, &a.room_id) else {
            return false;
        };
        crate::travel::approach_actor(a, anchor, 750, self.tick, self.simulation_version);
        if self.deposit(a).is_ok() {
            a.pending_delivery = false;
        }
        true
    }
    fn deposit_room(&self, owner: &str, room: &str) -> bool {
        room == "room-0"
            || self.buildings.iter().any(|b| {
                b.owner == owner
                    && b.room_id == room
                    && b.kind == "warehouse"
                    && b.hp > 0
                    && b.construction_ticks >= b.required_ticks
            })
    }
    pub(crate) fn gather_playable(&mut self, a: &mut Actor) -> Result<(), String> {
        if a.travel.is_some() {
            return Err("gather requires arrival".into());
        }
        let idx = self.room_index(&a.room_id)?;
        let n = self.rooms[idx]
            .resources
            .min(a.cargo_capacity.saturating_sub(a.cargo))
            .min(crate::scenario::number("gatherAmount") as u32);
        if n == 0 {
            return Err("资源耗尽或背包已满".into());
        }
        self.rooms[idx].resources -= n;
        a.cargo += n;
        a.action_tick = self.tick;
        a.state = "gathering".into();
        crate::action_runtime::action(
            &mut a.action_cue,
            crate::ActionCue::new(
                "gather",
                self.tick,
                4,
                Some(crate::travel::center(&a.room_id)),
            )
            .unwrap(),
            self.simulation_version,
        );
        self.event(
            "gather",
            format!(
                "{} 采集 {n} 建材入袋 ({}/{})",
                a.id, a.cargo, a.cargo_capacity
            ),
            Some(&a.owner),
        );
        Ok(())
    }
    fn heal_at_base(&self, a: &mut Actor) {
        if a.travel.is_none()
            && a.room_id == "room-0"
            && self
                .tick
                .is_multiple_of(crate::scenario::number("healIntervalTicks"))
        {
            a.hp = (a.hp + crate::scenario::number("healAmount") as u32).min(a.max_hp);
        }
    }

    pub(crate) fn task_tick(&mut self, a: &mut Actor) {
        if a.hp == 0 {
            a.travel = None;
            a.state = "downed".into();
            if let Some(t) = &mut a.task {
                t.stage = "failed".into();
                t.blocked_reason = Some("队员已倒地".into());
            }
            return;
        }
        if let Some(reason) = self.tactical_block(&a.id) {
            self.heal_at_base(a);
            a.state = if reason == "actor-recovering" {
                let recovery = self.tactics.as_ref().unwrap().actor_states[&a.id]
                    .recovery
                    .as_ref()
                    .unwrap();
                if self.tick < recovery.rising_tick {
                    "downed"
                } else {
                    "rising"
                }
            } else {
                let cast = self.tactics.as_ref().unwrap().actor_states[&a.id]
                    .cast
                    .as_ref()
                    .unwrap();
                if self.tick < cast.release_tick {
                    "casting"
                } else {
                    "cast-recovery"
                }
            }
            .into();
            return;
        }
        // Old recordings retain the preset safety controller even with a script.
        let preset_controls_retreat =
            self.simulation_version < 6 || self.players[&a.owner].script.is_none();
        let threshold = self.players[&a.owner].rule.retreat_hp;
        if preset_controls_retreat && a.hp * 100 <= a.max_hp * threshold {
            a.retreating = true;
        }
        // In sim6 healing is a property of resting at home, not a controller latch.
        if self.simulation_version >= 6 {
            self.heal_at_base(a);
        }
        if preset_controls_retreat && a.retreating {
            a.state = "retreating".into();
            if let Some(t) = &mut a.task {
                t.stage = "retreating".into();
                t.blocked_reason = Some("生命过低，正返回据点恢复".into());
            }
            if a.travel.is_some() {
                return;
            }
            if a.room_id != "room-0" {
                let _ = crate::travel::start_for_version(
                    a,
                    "room-0",
                    self.tick,
                    self.simulation_version,
                );
                a.state = "retreating".into();
                return;
            }
            if self.simulation_version < 6 {
                self.heal_at_base(a);
            }
            a.state = "recovering".into();
            if a.hp >= crate::scenario::number("recoverHp") as u32 {
                a.retreating = false;
            }
            return;
        }
        if a.travel.is_some() {
            if let Some(t) = &mut a.task {
                t.stage = "travelling".into();
            }
            return;
        }
        if a.pending_delivery && a.cargo > 0 && self.delivery_tick(a) {
            return;
        }
        let Some(mut task) = a.task.clone() else {
            a.state = "idle".into();
            return;
        };
        task.blocked_reason = None;
        let mut destination = task.target.clone();
        if task.kind == "return" {
            destination = "room-0".into();
        }
        if task.kind == "gather"
            && (a.cargo >= a.cargo_capacity
                || (a.cargo > 0
                    && self.rooms[self.room_index(&task.target).unwrap()].resources == 0))
        {
            destination = self
                .buildings
                .iter()
                .filter(|b| {
                    b.owner == a.owner
                        && b.kind == "warehouse"
                        && b.hp > 0
                        && b.construction_ticks >= b.required_ticks
                })
                .map(|b| b.room_id.clone())
                .chain(std::iter::once("room-0".into()))
                .min_by_key(|id| {
                    crate::travel::distance(a.world_position, crate::travel::center(id))
                })
                .unwrap();
            task.stage = "transporting".into();
        }
        if a.cargo > 0 && self.deposit_anchor(&a.owner, &a.room_id).is_some() {
            a.pending_delivery = true;
            self.delivery_tick(a);
            if a.pending_delivery {
                task.stage = "depositing".into();
                a.task = Some(task);
                return;
            }
        }
        if a.room_id != destination {
            let _ = crate::travel::start_for_version(
                a,
                &destination,
                self.tick,
                self.simulation_version,
            );
            task.stage = if destination != task.target {
                "transporting"
            } else {
                "travelling"
            }
            .into();
            a.task = Some(task);
            return;
        }
        match task.kind.as_str() {
            "gather" => {
                task.stage = "gathering".into();
                let unavailable = self.simulation_version >= 4
                    && self.rooms[self.room_index(&a.room_id).unwrap()].resources == 0;
                if (unavailable
                    || self.tick >= a.action_tick + crate::scenario::number("gatherIntervalTicks"))
                    && let Err(e) = self.gather_playable(a)
                {
                    task.blocked_reason = Some(e);
                    task.stage = "blocked".into();
                }
            }
            "build" => {
                let kind = task.building_kind.as_deref().unwrap_or("catalog");
                crate::travel::approach_actor(
                    a,
                    crate::travel::build_anchor(&a.room_id, kind),
                    750,
                    self.tick,
                    self.simulation_version,
                );
                if self.buildings.iter().any(|b| {
                    b.owner == a.owner
                        && b.room_id == a.room_id
                        && b.kind == kind
                        && b.hp > 0
                        && b.construction_ticks >= b.required_ticks
                }) {
                    task.stage = "completed".into();
                    a.state = "guarding".into();
                } else {
                    task.stage = "construction".into();
                    if let Err(e) = self.ensure_site(&a.owner, &a.room_id, kind) {
                        task.stage = "blocked".into();
                        task.blocked_reason = Some(e);
                    }
                    if self.simulation_version >= 4
                        && task.stage == "construction"
                        && crate::travel::distance(
                            a.world_position,
                            crate::travel::build_anchor(&a.room_id, kind),
                        ) > 2000
                    {
                        task.stage = "approaching".into();
                    }
                    a.state = "building".into();
                }
            }
            "claim" if self.simulation_version >= 8 => {
                crate::travel::approach_actor(
                    a,
                    crate::tactics::point_presence::anchor(&task.target),
                    1800,
                    self.tick,
                    self.simulation_version,
                );
                task.stage = "claiming".into();
                a.state = "claiming".into();
            }
            "guard" => {
                task.stage = "guarding".into();
                a.state = "guarding".into();
            }
            "return" => {
                task.stage = "completed".into();
                a.state = "idle".into();
            }
            _ => {}
        }
        a.task = Some(task);
    }
}

#[test]
fn preset_plan_orders_living_owned_actors_before_assignment() {
    let mut s = Session::new("preset".into(), crate::Mode::Training, 42);
    s.join("token".into()).unwrap();
    let mut actors = s.world.query::<(Entity, &Actor)>();
    let mut rows: Vec<_> = actors.iter(&s.world).collect();
    rows.sort_by(|a, b| b.1.id.cmp(&a.1.id));
    let mut dead = rows[0].1.clone();
    dead.hp = 0;
    let mut other = rows[0].1.clone();
    other.owner = "p2".into();
    rows.extend([(Entity::PLACEHOLDER, &dead), (Entity::PLACEHOLDER, &other)]);

    let plan = preset_plan(rows.into_iter(), "p1", "gather");
    let tasks: Vec<_> = plan
        .iter()
        .map(|(e, task)| {
            let actor = s.world.get::<Actor>(*e).unwrap();
            (
                actor.id.as_str(),
                task.kind.as_str(),
                task.target.as_str(),
                task.building_kind.as_deref(),
            )
        })
        .collect();
    assert_eq!(
        tasks,
        [
            ("p1-gatherer", "gather", "room-1", None),
            ("p1-guard", "guard", "room-3", None),
            ("p1-scout", "build", "room-3", Some("catalog")),
        ]
    );
}
