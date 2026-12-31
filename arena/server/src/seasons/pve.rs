//! One protected resource point in opt-in test matches. The guard shares
//! combat geometry, not the team roster, income index or logistics queue.
use super::{
    hall::impacts::Volley,
    hex::Hex,
    sight::{Index, Sight},
    world::{Actor, World},
};
use serde::{Deserialize, Serialize};

#[cfg(test)]
mod tests;

pub(super) const OWNER: &str = "pve";
const ROOM: Hex = Hex(5, 0);
const THRESHOLD: u32 = 10;
const WARNING: u64 = 2;
const ACTIVE: u64 = 30;
const COOLDOWN: u64 = 24;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(super) struct ResourcePoint {
    gathered: u32,
    spawn_at: Option<u64>,
    guard: Option<Actor>,
    until: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Warning {
    trigger: &'static str,
    threshold: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    spawn_at_tick: Option<u64>,
}

impl ResourcePoint {
    pub(super) fn preview(sight: &Sight<'_>) -> Option<Self> {
        let warning = sight.rooms.iter().find_map(|room| room.pve.as_ref())?;
        Some(Self {
            spawn_at: warning.spawn_at_tick,
            guard: sight
                .actors
                .iter()
                .copied()
                .find(|a| a.owner == OWNER)
                .cloned(),
            ..Self::default()
        })
    }

    pub(super) fn warning(&self, room: Hex) -> Option<Warning> {
        // Public room marker + telegraph only. Never reveal progress, target,
        // hidden occupants, current HP or when somebody cleared the guard.
        (room == ROOM).then_some(Warning {
            trigger: "resource_pressure",
            threshold: THRESHOLD,
            spawn_at_tick: self.spawn_at,
        })
    }

    pub(super) fn harvested(&mut self, tick: u64, room: Hex, amount: u32) {
        if room != ROOM || self.spawn_at.is_some() || tick < self.until {
            return;
        }
        self.gathered += amount;
        if self.gathered >= THRESHOLD {
            self.gathered = 0;
            // Harvest settles into tick + 1. Give two full decisions to leave.
            self.spawn_at = Some(tick + 1 + WARNING);
        }
    }

    pub(super) fn advance(&mut self, tick: u64) {
        if self.spawn_at == Some(tick) {
            self.spawn_at = None;
            self.until = tick + ACTIVE;
            self.guard = Some(Actor {
                id: format!("pve:5:0:{tick}"),
                owner: OWNER.into(),
                role: "guard".into(),
                room_id: ROOM,
                hall_step: None,
                bridge_columns: false,
                hp: 80,
                max_hp: 80,
                cargo: 0,
                cargo_capacity: 0,
                state: "guarding".into(),
                revive_at: None,
            });
        } else if self.guard.is_some() && tick >= self.until {
            self.guard = None;
            self.until = tick + COOLDOWN;
        }
    }

    pub(super) fn apply_hit(&mut self, id: &str, damage: u32, tick: u64) -> bool {
        let Some(guard) = self.guard.as_mut().filter(|a| a.id == id) else {
            return false;
        };
        guard.hp = guard.hp.saturating_sub(damage);
        if guard.hp == 0 {
            self.guard = None;
            self.until = tick + 1 + COOLDOWN;
        }
        true
    }
}

impl World {
    pub(super) fn configure_resource_pve(&mut self, enabled: bool) {
        if enabled && self.season.id.starts_with("test-") {
            self.resource_pve = Some(ResourcePoint::default());
            self.nets = Some(Default::default());
        }
    }

    pub(super) fn guard_attack(&self, index: &Index<'_>, volley: &mut Volley) {
        let Some(guard) = self.guard() else { return };
        // One target from the pre-combat frame; never read pending orders.
        let target = index
            .at(ROOM)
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
        }
    }

    pub(super) fn guard(&self) -> Option<&Actor> {
        self.resource_pve.as_ref()?.guard.as_ref()
    }

    pub(super) fn combatants(&self) -> impl Iterator<Item = &Actor> {
        self.actors.values().chain(self.guard())
    }

    pub(super) fn combatant(&self, id: &str) -> Option<&Actor> {
        self.actors
            .get(id)
            .or_else(|| self.guard().filter(|a| a.id == id))
    }
}
