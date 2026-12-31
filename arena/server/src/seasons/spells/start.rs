use super::{
    super::{
        orders::{Order, selected_index},
        rules::Outcome,
        world::{Actor, World},
    },
    INK, Pending,
};
use std::collections::BTreeMap;

impl World {
    pub(super) fn reach(&self, caster: &Actor, target: &Actor) -> Result<(), &'static str> {
        if target.hp == 0
            || target.room_id != caster.room_id
            || !self.spotter(&caster.owner)(target)
        {
            return Err("targetGone");
        }
        if self.teams[&target.owner].player.home == target.room_id {
            return Err("baseProtected");
        }
        let a = caster.hall_position();
        let b = target.hall_position();
        if (a.x - b.x).pow(2) + (a.y - b.y).pow(2) + (a.z - b.z).pow(2) > INK.range_milli.pow(2) {
            return Err("outOfRange");
        }
        if !self.clear_shot(caster, target) {
            return Err("cover");
        }
        Ok(())
    }

    fn begin_ink(&mut self, id: &str, target: &str, result: &Outcome) -> Result<(), &'static str> {
        let actor = &self.actors[id];
        let tick = self.tick + 1;
        if actor.role != "guard" {
            return Err("staffRequired");
        }
        if tick + INK.release_delay_ticks > self.season.tick_at(self.season.ends_at) {
            return Err("seasonEnding");
        }
        let ink = &self.teams[&actor.owner].ink;
        if tick < ink.ready {
            return Err("cooldown");
        }
        if ink.energy < INK.energy_cost {
            return Err("energy");
        }
        self.reach(actor, &self.actors[target])?;
        let index = selected_index(actor, &result.intents).unwrap();
        let chant = result
            .chants
            .iter()
            .find(|c| c.is_bound(index, id, target, self.tick))
            .ok_or("chantMissing")?;
        let cast = Pending {
            actor: id.into(),
            target: target.into(),
            room: actor.room_id,
            origin: actor.hall_position(),
            start: tick,
            source: chant.skill_source_hash.clone(),
            failure: chant.failure().map(String::from),
        };
        let ink = &mut self.teams.get_mut(&actor.owner).unwrap().ink;
        if ink.energy == INK.max_energy {
            ink.regen = tick + INK.regeneration_ticks;
        }
        ink.energy -= INK.energy_cost;
        ink.ready = tick + INK.cooldown_ticks;
        ink.busy = tick + INK.release_delay_ticks + INK.recovery_ticks;
        ink.pending = Some(cast);
        Ok(())
    }

    pub(in crate::seasons) fn start_spells(
        &mut self,
        orders: &BTreeMap<String, Order>,
        scripts: &BTreeMap<String, Outcome>,
    ) -> BTreeMap<String, &'static str> {
        let mut blocked = BTreeMap::new();
        for (id, order) in orders {
            if let Order::Cast(target) = order {
                let result = &scripts[&self.actors[id].owner];
                if let Err(reason) = self.begin_ink(id, target, result) {
                    blocked.insert(id.clone(), reason);
                }
            }
        }
        blocked
    }
}
