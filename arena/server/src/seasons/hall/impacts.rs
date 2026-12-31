//! Short presentation history, separate from the durable score and decision ledgers.
use super::{Hex, World};
use crate::seasons::world::Actor;
use serde_json::{Value, json};
use std::collections::{BTreeMap, VecDeque};

#[derive(Debug)]
struct Hit {
    owner: String,
    room: Hex,
    source: Option<String>,
    target: String,
    damage: u32,
    remaining: u32,
    kind: &'static str,
}

#[derive(Default, Debug)]
pub(in crate::seasons) struct Volley {
    hits: Vec<Hit>,
    power: BTreeMap<String, BTreeMap<String, u32>>,
}

impl Volley {
    pub fn staggered(&self, id: &str) -> bool {
        self.hits
            .iter()
            .any(|h| h.target == id && h.kind == "melee" && h.damage >= 25)
    }
    pub fn remaining(&self, actor: &Actor) -> u32 {
        actor.hp.saturating_sub(
            self.power
                .get(&actor.id)
                .map_or(0, |team| team.values().sum()),
        )
    }
    pub fn spell(&mut self, caster: &Actor, target: &Actor, power: u32) -> u32 {
        self.debit(&caster.owner, target, power).0
    }

    // Attribution and receipts use the same HP budget, including overkill
    // from a later attacker in this simultaneous volley.
    fn debit(&mut self, owner: &str, target: &Actor, power: u32) -> (u32, u32) {
        let remaining = self.remaining(target);
        let actual = remaining.min(power);
        if actual > 0 {
            *self
                .power
                .entry(target.id.clone())
                .or_default()
                .entry(owner.to_owned())
                .or_default() += actual;
        }
        (actual, remaining)
    }

    pub fn strike(&mut self, world: &World, a: &Actor, b: &Actor, power: u32) {
        let p = a.hall_position();
        let q = b.hall_position();
        let close = (p.x - q.x).pow(2) + (p.y - q.y).pow(2) + (p.z - q.z).pow(2) <= 1800 * 1800;
        let source = (b.owner == super::super::pve::OWNER || world.spotter(&b.owner)(a))
            .then(|| a.id.clone());
        self.add(
            &a.owner,
            source,
            b,
            power,
            if close { "melee" } else { "shot" },
        );
    }

    pub fn tower(&mut self, owner: &str, b: &Actor) {
        self.add(owner, None, b, 20, "shot");
    }

    fn add(
        &mut self,
        owner: &str,
        source: Option<String>,
        b: &Actor,
        power: u32,
        kind: &'static str,
    ) {
        let (damage, remaining) = self.debit(owner, b, power);
        if damage > 0 {
            self.hits.push(Hit {
                owner: owner.to_owned(),
                room: b.room_id,
                source,
                target: b.id.clone(),
                damage,
                remaining,
                kind,
            });
        }
    }
}

#[derive(Default, Debug)]
pub(in crate::seasons) struct Impacts(VecDeque<(u64, Vec<Hit>)>);

impl Impacts {
    // One guard per room; a victim can receive at most one such hit.
    pub(in crate::seasons) fn guard_hits(&self) -> BTreeMap<&str, (&str, u32)> {
        self.0
            .back()
            .into_iter()
            .flat_map(|(_, hits)| hits)
            .filter(|h| h.owner == super::super::pve::OWNER)
            .filter_map(|h| Some((h.target.as_str(), (h.source.as_deref()?, h.damage))))
            .collect()
    }

    pub fn finish(&mut self, tick: u64, volley: Volley) -> BTreeMap<String, BTreeMap<String, u32>> {
        if self.0.len() == 3 {
            self.0.pop_front();
        }
        self.0.push_back((tick, volley.hits));
        volley.power
    }

    pub(super) fn view(&self, world: &World, room: Hex, owner: &str) -> Vec<Value> {
        let spotted = world.spotter(owner);
        let visible = |a: &Actor| a.room_id == room && a.hp > 0 && spotted(a);
        let mut events = Vec::new();
        for (tick, hits) in &self.0 {
            for h in hits.iter().filter(|h| h.room == room) {
                let Some(target) = world.combatant(&h.target) else {
                    continue;
                };
                let source = h.source.as_ref().and_then(|id| world.combatant(id));
                if target.owner != owner && h.owner != owner {
                    continue;
                }
                if !visible(target) {
                    continue;
                }
                let source = source.filter(|a| visible(a)).map(|a| &a.id);
                let id = format!("{tick}:{}:{}", h.target, h.remaining);
                events.push(json!({"id":id,"tick":tick,"kind":h.kind,"source":source,
                    "target":h.target,"damage":h.damage}));
            }
        }
        events
    }
}
