//! The clock belongs to the page. A notebook records who has read it, not
//! a fresh copy of its lifetime. Catalog entries only exist at real shelves.
use super::{hex::Hex, sight::Kind, world::World};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

mod read;
#[cfg(test)]
mod tests;

const PERIOD: u64 = 120;
const EXPERIMENT: u32 = 3;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Invocation {
    pub actor_id: String,
    pub shelf_id: Hex,
    pub key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Operation {
    ScanShelf,
    IdentifyShelf,
    InvokePage { key: String },
}

#[derive(Default, Debug, Serialize, Deserialize)]
pub struct Notebook {
    known: BTreeMap<Hex, Entry>,
    pub receipts: Vec<Value>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Entry {
    key: String,
    expires: u64,
    identified: Option<u64>,
}

impl Entry {
    fn output(&self, tick: u64) -> u32 {
        if self.expires - tick > PERIOD / 2 {
            2
        } else {
            1
        }
    }

    fn view(&self, tick: u64) -> Value {
        json!({"key":self.key,"effectId":"water-1","expiresAtTick":self.expires,
            "identifiedAtTick":self.identified,
            "recipe":self.recipe(tick)})
    }

    fn recipe(&self, tick: u64) -> Option<Value> {
        self.identified
            .map(|_| json!({"cargo":1,"compute":1,"supplies":self.output(tick)}))
    }
}

impl World {
    pub(super) fn local_archive(&self, room: Hex) -> Option<Value> {
        if matches!(self.kind(room), Kind::Shelf | Kind::Core) {
            self.archive_at(room)
        } else {
            None
        }
    }

    pub(super) fn pages_view(&self, owner: &str) -> Value {
        let team = &self.teams[owner];
        let book = &team.pages;
        let here: BTreeSet<_> = team
            .actors
            .iter()
            .map(|id| &self.actors[id])
            .filter(|a| a.hp > 0)
            .map(|a| a.room_id)
            .collect();
        let shelves: Vec<_> = here
            .into_iter()
            .filter_map(|room| {
                let position = self.local_archive(room)?;
                let entry = book.known.get(&room).filter(|e| e.expires > self.tick);
                Some(json!({"shelfId":room, "roomId":room, "edgeId":"hall:west",
                "position":position, "experimentCost":EXPERIMENT,
                "candidate":entry.map(|e|e.view(self.tick))}))
            })
            .collect();
        json!({"shelves":shelves, "receipts":book.receipts})
    }
}
