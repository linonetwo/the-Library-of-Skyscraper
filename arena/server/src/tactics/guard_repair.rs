use crate::{Actor, Command, Session};
use std::cmp::Reverse;

impl Session {
    /// Live controller only: replay consumes the resulting ordinary repair commands.
    pub fn run_guard_repairs(&mut self) {
        if self.simulation_version < 8 || self.result.is_some() {
            return;
        }
        let mut actors = self.world.query::<&Actor>();
        let mut orders: Vec<_> = actors
            .iter(&self.world)
            .filter(|a| a.role == "guard")
            .filter_map(|a| {
                self.guard_repair_target(a)
                    .map(|target| (a.owner.clone(), a.id.clone(), target.to_owned()))
            })
            .collect();
        orders.sort_unstable();
        for (owner, actor_id, building_id) in orders {
            let _ = self.command(
                &owner,
                Command::Repair {
                    actor_id,
                    building_id,
                },
            );
        }
    }

    fn guard_repair_target(&self, actor: &Actor) -> Option<&str> {
        let player = &self.players[&actor.owner];
        let task = actor.task.as_ref()?;
        if player.script.is_some()
            || task.kind != "guard"
            || task.stage != "guarding"
            || task.target != actor.room_id
            || actor.hp * 100 <= actor.max_hp * player.rule.retreat_hp
            || actor.cargo > 0
            || self.tactics.as_ref()?.actor_states[&actor.id]
                .attack_target_id
                .is_some()
            || self
                .enemies
                .iter()
                .any(|e| e.hp > 0 && e.room_id == actor.room_id)
        {
            return None;
        }
        self.buildings
            .iter()
            .filter(|b| self.repair_blocker(actor, Some(b)).is_none())
            .min_by_key(|b| {
                (
                    Reverse(b.max_hp - b.hp),
                    crate::travel::distance(actor.world_position, b.world_position),
                    b.id.as_str(),
                )
            })
            .map(|b| b.id.as_str())
    }
}
