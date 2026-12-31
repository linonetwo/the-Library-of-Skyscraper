//! Guards share combat geometry, not the roster, income index or logistics queue.
use super::{
    hall::impacts::Volley,
    hex::Hex,
    sight::{Index, Sight},
    world::{Actor, World},
};
use encounter::Encounter;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
pub(super) use triggers::Warning;

mod encounter;
mod movement;
#[cfg(test)]
mod tests;
mod triggers;

pub(super) const OWNER: &str = "pve";
const ROOM: Hex = Hex(5, 0);
const CORE: Hex = Hex(0, 0);

// Keep the original resource-only save shape. The presence of `extra`,
// even empty, opts this particular table into shelf and core encounters.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(super) struct ResourcePoint {
    #[serde(flatten)]
    resource: Encounter,
    #[serde(skip_serializing_if = "Option::is_none")]
    extra: Option<BTreeMap<Hex, Encounter>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    mobile: bool,
}

impl ResourcePoint {
    pub(super) fn preview(sight: &Sight<'_>) -> Option<Self> {
        // Preserve this table's capability even when no encounter is in sight.
        let mut result = sight.mobile_guards.then(|| Self {
            mobile: true,
            ..Default::default()
        });
        for room in &sight.rooms {
            let Some(warning) = &room.pve else { continue };
            let points = result.get_or_insert_with(Self::default);
            let state = if room.id == ROOM {
                &mut points.resource
            } else {
                points
                    .extra
                    .get_or_insert_default()
                    .entry(room.id)
                    .or_default()
            };
            state.spawn_at = warning.spawn_at_tick;
            state.guard = sight
                .actors
                .iter()
                .copied()
                .find(|a| a.owner == OWNER && a.room_id == room.id)
                .cloned();
        }
        result
    }

    pub(super) fn apply_hit(&mut self, id: &str, damage: u32, tick: u64) -> bool {
        id.starts_with("pve:")
            && std::iter::once(&mut self.resource)
                .chain(self.extra.iter_mut().flat_map(|m| m.values_mut()))
                .any(|s| s.apply_hit(id, damage, tick))
    }
}

impl World {
    pub(super) fn configure_pve(&mut self, resource: bool, all: bool) {
        if (resource || all) && self.season.id.starts_with("test-") {
            let mut points = ResourcePoint {
                extra: all.then(BTreeMap::new),
                mobile: true,
                ..Default::default()
            };
            points.advance(self.tick, &self.season);
            self.resource_pve = Some(points);
        }
    }

    pub(super) fn pve_mobile(&self) -> bool {
        self.resource_pve.as_ref().is_some_and(|p| p.mobile)
    }

    // Per mille at the guard's current foot, after this turn's releases.
    pub(super) fn pve_speed(&self, a: &Actor) -> u32 {
        debug_assert_eq!(a.owner, OWNER);
        1000
    }

    pub(super) fn guard_attack(
        &self,
        index: &Index<'_>,
        volley: &mut Volley,
    ) -> Vec<(Hex, String)> {
        let mut pursuits = Vec::new();
        for guard in self.guards() {
            // One target from the pre-combat frame; never read pending orders.
            let target = index
                .at(guard.room_id)
                .iter()
                .copied()
                .filter(|a| a.owner != OWNER && self.sees(guard, a) && self.clear_shot(guard, a))
                .min_by_key(|a| {
                    (
                        a.role != "guard",
                        a.state != "attacking",
                        a.cargo == 0,
                        &a.id,
                    )
                });
            if let Some(target) = target {
                volley.strike(self, guard, target, 20);
                if self.pve_mobile() {
                    pursuits.push((guard.room_id, target.id.clone()));
                }
            }
        }
        pursuits
    }

    pub(super) fn guards(&self) -> impl Iterator<Item = &Actor> {
        self.resource_pve.iter().flat_map(|p| {
            std::iter::once(&p.resource)
                .chain(p.extra.iter().flat_map(|m| m.values()))
                .filter_map(|s| s.guard.as_ref())
        })
    }

    pub(super) fn combatants(&self) -> impl Iterator<Item = &Actor> {
        self.actors.values().chain(self.guards())
    }

    pub(super) fn combatant(&self, id: &str) -> Option<&Actor> {
        self.actors
            .get(id)
            .or_else(|| self.guards().find(|a| a.id == id))
    }
}
