//! Blink v1: choose a supported stop on the caster's own route, never raw client coordinates.
use super::{Actor, Focus, Hex, Point};
use crate::seasons::world::World;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use skyscraper_arena_server::atrium::{self, Channel, Surface};

pub(super) const COST: u32 = 1;
pub(super) const COOLDOWN: u64 = 8;
pub(super) const DELAY: u64 = 2;
pub(super) const RECOVERY: u64 = 1;
const RANGE: i64 = 3000;

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Book {
    learned: u64,
    shelf: Hex,
    pub ready: u64,
}

#[derive(Debug, Copy, Clone, Serialize, Deserialize, PartialEq, Default)]
pub(super) enum Ground {
    #[default]
    Step,
    Net,
}

#[derive(Debug, Copy, Clone, Serialize, Deserialize, PartialEq)]
pub(super) struct Landing {
    #[serde(default)]
    pub kind: Ground,
    pub step: usize,
    pub point: Point,
}

impl Landing {
    pub fn id(&self) -> String {
        let route = match self.kind {
            Ground::Step => "hall-step",
            Ground::Net => "net",
        };
        format!("{route}:{}", self.step)
    }
}

impl Focus {
    pub(in crate::seasons) fn discover_blink(&mut self, tick: u64, shelf: Hex) -> bool {
        if self.blink.is_some() {
            return false;
        }
        self.blink = Some(Book {
            learned: tick,
            shelf,
            ready: 0,
        });
        true
    }
}

impl World {
    pub(super) fn landings<'a>(&'a self, guard: &'a Actor) -> impl Iterator<Item = Landing> + 'a {
        let from = guard.hall_position();
        guard.hall_steps().filter_map(move |(step, point)| {
            if step == guard.hall_step.unwrap_or_default()
                || from.z != point.z
                || (from.x - point.x).pow(2) + (from.y - point.y).pow(2) > RANGE.pow(2)
                || !matches!(
                    atrium::support_at(point),
                    Some(Surface::Floor(_) | Surface::Bridge)
                )
                || !self.clear_line(guard.room_id, from, point, Channel::Walk)
            {
                return None;
            }
            Some(Landing {
                kind: Ground::Step,
                step,
                point,
            })
        })
    }

    pub(in crate::seasons) fn blink_view(&self, owner: &str) -> Value {
        let team = &self.teams[owner];
        let guard = &self.actors[&team.actors[2]];
        let book = team.ink.blink.as_ref();
        let landings: Vec<_> = if book.is_some() && guard.hp > 0 {
            self.landings(guard)
                .map(|l| json!({"id":l.id(),"x":l.point.x,"y":l.point.y,"z":l.point.z}))
                .collect()
        } else {
            vec![]
        };
        json!({"known":book.is_some(), "actorId":guard.id, "landings":landings,
            "readyTick":book.map_or(0, |b|b.ready), "learnedAtTick":book.map(|b|b.learned),
            "shelfId":book.map(|b|b.shelf), "recipe":book.map(|_|"blink-v1")})
    }
}
