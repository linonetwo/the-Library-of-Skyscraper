//! A single room's warning, active guard and cooldown, on the season clock.
use super::{Actor, Hex, OWNER};
use serde::{Deserialize, Serialize};

pub(super) const WARNING: u64 = 2;
pub(super) const ACTIVE: u64 = 30;
pub(super) const COOLDOWN: u64 = 24;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(super) struct Encounter {
    pub gathered: u32,
    pub spawn_at: Option<u64>,
    pub guard: Option<Actor>,
    until: u64,
}

impl Encounter {
    pub fn ready(&self, tick: u64) -> bool {
        self.spawn_at.is_none() && self.guard.is_none() && tick >= self.until
    }

    pub fn warn(&mut self, first_visible: u64) {
        self.spawn_at = Some(first_visible + WARNING);
    }

    pub fn advance(&mut self, room: Hex, tick: u64) {
        if self.spawn_at == Some(tick) {
            self.spawn_at = None;
            self.until = tick + ACTIVE;
            self.guard = Some(Actor {
                id: format!("pve:{}:{}:{tick}", room.0, room.1),
                owner: OWNER.into(),
                role: "guard".into(),
                room_id: room,
                hall_step: None,
                pve_position: None,
                bridge_columns: false,
                hp: 80,
                max_hp: 80,
                cargo: 0,
                cargo_capacity: 0,
                state: "guarding".into(),
                revive_at: None,
            });
        } else if self.guard.is_some() && tick >= self.until {
            self.retire(tick);
        }
    }

    fn retire(&mut self, tick: u64) {
        self.guard = None;
        self.until = tick + COOLDOWN;
    }

    pub fn apply_hit(&mut self, id: &str, damage: u32, tick: u64) -> bool {
        let Some(guard) = self.guard.as_mut().filter(|a| a.id == id) else {
            return false;
        };
        guard.hp = guard.hp.saturating_sub(damage);
        if guard.hp == 0 {
            self.retire(tick + 1);
        }
        true
    }
}
