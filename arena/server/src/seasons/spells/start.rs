use super::{
    super::{
        orders::{Order, selected_index},
        rules::Outcome,
        world::{Actor, World},
    },
    INK, Pending, blink, bolt, net,
};
use skyscraper_arena_server::{ScriptAction, SkillId};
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

    fn begin_cast(&mut self, id: &str, target: &str, result: &Outcome) -> Result<(), &'static str> {
        let actor = &self.actors[id];
        let tick = self.tick + 1;
        if actor.role != "guard" {
            return Err("staffRequired");
        }
        let ink = &self.teams[&actor.owner].ink;
        let index = selected_index(actor, &result.intents).unwrap();
        let ScriptAction::Cast { skill_id, .. } = result.intents[index].action else {
            unreachable!()
        };
        let (ready, cost, delay, recovery) = match skill_id {
            SkillId::InkStrike => (
                ink.ready,
                INK.energy_cost,
                INK.release_delay_ticks,
                INK.recovery_ticks,
            ),
            SkillId::Blink => (
                ink.blink.as_ref().ok_or("bookRequired")?.ready,
                blink::COST,
                blink::DELAY,
                // busyUntil is exclusive. The release tick precedes recovery.
                blink::RECOVERY + 1,
            ),
            SkillId::SlowNet => {
                if self.nets.is_none() || ink.blink.is_none() {
                    return Err("bookRequired");
                }
                (ink.net_ready, net::COST, blink::DELAY, blink::RECOVERY + 1)
            }
            SkillId::FolioBolt => {
                if self.bolts.is_none() || ink.blink.is_none() {
                    return Err("bookRequired");
                }
                (
                    ink.bolt_ready,
                    bolt::COST,
                    blink::DELAY,
                    blink::RECOVERY + 1,
                )
            }
        };
        let flight = if skill_id == SkillId::FolioBolt {
            bolt::STEPS
        } else {
            0
        };
        if tick + delay + flight > self.season.tick_at(self.season.ends_at) {
            return Err("seasonEnding");
        }
        if tick < ready {
            return Err("cooldown");
        }
        if ink.energy < cost {
            return Err("energy");
        }
        let landing = match skill_id {
            SkillId::InkStrike => {
                self.reach(actor, &self.actors[target])?;
                None
            }
            SkillId::Blink => Some(
                self.landings(actor)
                    .find(|l| l.id() == target)
                    .ok_or("surfaceBlocked")?,
            ),
            SkillId::SlowNet => Some(
                self.anchors(actor)
                    .find(|a| a.id() == target)
                    .ok_or("surfaceBlocked")?,
            ),
            SkillId::FolioBolt => {
                self.bolt_target(actor, target).ok_or("targetGone")?;
                None
            }
        };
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
            failure: chant.failure_for(skill_id).map(String::from),
            landing,
            bolt: (skill_id == SkillId::FolioBolt).then_some(index),
        };
        let ink = &mut self.teams.get_mut(&actor.owner).unwrap().ink;
        if ink.energy == INK.max_energy {
            ink.regen = tick + INK.regeneration_ticks;
        }
        ink.energy -= cost;
        match skill_id {
            SkillId::InkStrike => ink.ready = tick + INK.cooldown_ticks,
            SkillId::Blink => ink.blink.as_mut().unwrap().ready = tick + blink::COOLDOWN,
            SkillId::SlowNet => ink.net_ready = tick + net::COOLDOWN,
            SkillId::FolioBolt => ink.bolt_ready = tick + bolt::COOLDOWN,
        }
        ink.busy = tick + delay + recovery;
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
                if let Err(reason) = self.begin_cast(id, target, result) {
                    blocked.insert(id.clone(), reason);
                }
            }
        }
        blocked
    }
}
