use super::{
    super::{hall::impacts::Volley, world::World},
    INK,
    blink::Ground,
    json,
    view::Finish,
};
use std::collections::{BTreeMap, VecDeque};

impl World {
    pub(in crate::seasons) fn release_spells(
        &mut self,
        volley: &mut Volley,
        blocked: &mut BTreeMap<String, &'static str>,
    ) {
        let tick = self.tick + 1;
        self.step_bolts(volley);
        self.casts.0.retain(|r| tick - r.tick < 4);
        // Freeze interruptions before settling any spell so simultaneous
        // releases can't cancel each other through team iteration order.
        let mut due = VecDeque::new();
        for team in self.teams.values_mut() {
            let ink = &mut team.ink;
            if ink.energy < INK.max_energy && tick >= ink.regen {
                ink.energy += 1;
                ink.regen = tick + INK.regeneration_ticks;
            }
            let Some(current) = &ink.pending else {
                continue;
            };
            let caster = &self.actors[&current.actor];
            let interruption = if volley.remaining(caster) == 0 {
                Some("actorDowned")
            } else if volley.staggered(&caster.id) {
                Some("heavyHit")
            } else {
                None
            };
            if interruption.is_some() || tick >= current.release_tick() {
                due.push_back((ink.pending.take().unwrap(), interruption));
            }
        }
        // Every simultaneous shot sees the pre-blink positions.
        let mut moves = Vec::new();
        let mut fields = Vec::new();
        while let Some((c, stop)) = due.pop_front() {
            let caster = &self.actors[&c.actor];
            let mut reason = stop.or(match c.failure.as_deref() {
                Some("chant-error") => Some("chantError"),
                Some(_) => Some("chantMismatch"),
                None => None,
            });
            let mut damage = 0;
            let mut impact = None;
            if c.bolt.is_some() {
                if reason.is_none() {
                    match self.launch(&c) {
                        Some(arrow) => self.bolts.as_mut().unwrap().active.push(arrow),
                        None => reason = Some("targetGone"),
                    }
                }
            } else if let Some(landing) = c.landing {
                if reason.is_none() {
                    if caster.room_id == c.room
                        && caster.hall_position() == c.origin
                        && match landing.kind {
                            Ground::Step => {
                                self.landings(caster).any(|candidate| candidate == landing)
                            }
                            Ground::Net => {
                                self.anchors(caster).any(|candidate| candidate == landing)
                            }
                        }
                    {
                        match landing.kind {
                            Ground::Step => moves.push((c.actor.clone(), landing.step)),
                            Ground::Net => fields.push(self.weave(&c, landing.point)),
                        }
                        impact = Some(landing.point);
                    } else {
                        reason = Some("surfaceBlocked");
                    }
                }
            } else if reason.is_none() {
                let target = &self.actors[&c.target];
                if let Err(why) = self.reach(caster, target) {
                    reason = Some(why);
                } else {
                    damage = volley.spell(caster, target, INK.damage);
                    impact = (damage > 0).then(|| target.hall_position());
                    if damage == 0 {
                        reason = Some("targetGone");
                    } else if volley.remaining(target) == 0 && target.role == "guard" {
                        // This tick's simultaneous releases are already in `due`.
                        // Only an unfinished wind-up can still be interrupted.
                        let focus = &mut self.teams.get_mut(&target.owner).unwrap().ink;
                        if let Some(pending) = focus.pending.take() {
                            due.push_back((pending, Some("actorDowned")));
                        }
                    }
                }
            }
            let phase = match (stop, reason) {
                (Some(_), _) => "interrupted",
                (_, Some(_)) => "rejected",
                _ => "released",
            };
            if let Some(reason) = reason {
                blocked.insert(c.actor.clone(), reason);
            }
            let team = self.teams.get_mut(&caster.owner).unwrap();
            team.ink.last = Some(
                json!({"skillId":c.skill(),"tick":tick,"startedTick":c.start,
                "actorId":c.actor,"targetId":c.target,"skillSourceHash":c.source,
                "phase":phase,"reason":reason,"damage":damage,"origin":c.origin,"impact":impact}),
            );
            self.casts.0.push_back(Finish {
                cast: c,
                tick,
                phase,
                impact,
                damage,
            });
        }
        if let Some(nets) = &mut self.nets {
            nets.settle(tick, fields);
        }
        for (id, step) in moves {
            self.actors.get_mut(&id).unwrap().hall_step = (step > 0).then_some(step);
        }
    }
}
