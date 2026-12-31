use super::{
    rules::Outcome,
    schedule::Phase,
    timeline::Turn,
    world::{Plan, Program, World},
};
use serde::{Deserialize, Serialize};
use skyscraper_arena_server::PublishedScript;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, Deserialize)]
pub enum Change {
    Join(String),
    Strategy(String, Plan),
    Publish(String, Box<PublishedScript>),
}

impl World {
    pub fn apply(&mut self, change: Change) -> String {
        match change {
            Change::Join(ticket) => self.join(ticket),
            Change::Strategy(id, plan) => {
                let team = self.teams.get_mut(&id).unwrap();
                team.index_active();
                // Even re-selecting the same preset cancels older compiles.
                team.next_publication();
                team.player.plan = plan;
                team.program = None;
                team.record(self.tick, "plan", "小队改用预制规则");
                id
            }
            Change::Publish(id, script) => {
                let team = self.teams.get_mut(&id).unwrap();
                team.deploy_version(&script, self.tick);
                let memory = team
                    .program
                    .take()
                    .filter(|old| old.script.bundle["sourceHash"] == script.bundle["sourceHash"])
                    .map(|old| old.memory)
                    .unwrap_or_default();
                team.program = Some(Program {
                    script: *script,
                    published: self.tick,
                    last_error: None,
                    memory,
                });
                // Rollbacks also publish, but skip compile-time registration.
                team.next_publication();
                team.record(self.tick, "publish", "已部署新规则，下一拍生效");
                id
            }
        }
    }

    pub fn advance(&mut self, scripts: BTreeMap<String, Outcome>) {
        let old_phase = self.phase();
        if old_phase == Phase::Settled {
            return;
        }
        let orders = self.orders(&scripts);
        let mut trace = Turn::begin(self, &scripts, &orders);
        let mut misses = self.start_spells(&orders, &scripts);
        for (owner, result) in scripts {
            let team = self.teams.get_mut(&owner).unwrap();
            let program = team.program.as_mut().unwrap();
            team.script_health
                .observe(self.tick + 1, program, result.error.as_deref());
            if let Some(memory) = result.memory {
                program.memory = memory;
            }
            if let Some(tasks) = result.tasks {
                team.tasks = tasks;
            }
            if program.last_error != result.error {
                program.last_error = result.error.clone();
                team.record(
                    self.tick,
                    "script",
                    result.error.unwrap_or_else(|| "规则恢复执行".into()),
                );
            }
        }
        misses.extend(self.fight(&orders));
        trace.after_combat(self, misses);
        let mut logistics = self.act(orders);
        self.tick += 1;
        if let Some(point) = &mut self.resource_pve {
            point.advance(self.tick, &self.season);
        }
        self.recover();
        self.accrue_into(&mut logistics);
        trace.finish(self, logistics);
        let phase = self.phase();
        if phase != Phase::Settled {
            self.fill_roster();
            self.update_opponents();
        }
        if phase != old_phase {
            let message = match phase {
                Phase::Opening => unreachable!(),
                Phase::Expansion => "进入扩张期",
                Phase::Conflict => "进入冲突期，核心书库可争夺",
                Phase::Settled => "本场结束，积分和排名已封存",
            };
            for team in self.teams.values_mut() {
                team.close_phase(old_phase, self.tick);
                team.record(self.tick, "phase", message)
            }
        }
    }
}
