use super::{Knowledge, Page, Receipt, Rules, Shelf};
use crate::{Mode, Position, ScenarioId, Session};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfView {
    tick: u64,
    shelf_id: String,
    room_id: String,
    position: Position,
    reach_milli: u64,
    experiment_cost: u32,
    candidate: Option<Page>,
    receipt: Option<Receipt>,
    remaining_ticks: Option<u64>,
}

impl Session {
    pub(crate) fn training_shelf(&self) -> Result<Shelf, String> {
        if self.mode != Mode::Training
            || self.simulation_version != 8
            || self.scenario_id != Some(ScenarioId::FirstExpedition)
        {
            return Err("shelf requires first-expedition training".into());
        }
        // The effect starts with the expedition, not the first scan or copy.
        Ok(Shelf::new(
            0,
            Page {
                key: "7·水 / β".into(),
                effect_id: "water-1".into(),
            },
            Rules {
                shelf_id: "room-1-shelf-2".into(),
                // Move targets the room center (8, 0); the shelf is at (5, -2).
                reach_milli: 4000,
                experiment_cost: 3,
                lifetime_ticks: 120,
            },
        ))
    }

    pub fn shelf_view(&self, owner: &str) -> Result<ShelfView, String> {
        let shelf = self.training_shelf()?;
        let (room_id, position) = shelf.location(self)?;
        let knowledge = self.shelf_knowledge.get(owner);
        Ok(ShelfView {
            room_id,
            position,
            tick: self.tick,
            remaining_ticks: shelf.remaining_ticks(self, owner, &shelf.page),
            shelf_id: shelf.rules.shelf_id,
            reach_milli: shelf.rules.reach_milli,
            experiment_cost: shelf.rules.experiment_cost,
            candidate: knowledge.map(|_| shelf.page),
            receipt: match knowledge {
                Some(Knowledge::Identified(receipt)) => Some(*receipt),
                _ => None,
            },
        })
    }
}
