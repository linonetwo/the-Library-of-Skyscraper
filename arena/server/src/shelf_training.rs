//! One training shelf. Only the authenticated shelf view reveals discoveries.
use crate::{Actor, Position, Session, travel, travel_map};
use serde::{Deserialize, Serialize};

mod view;
pub use view::ShelfView;
#[cfg(test)]
mod script_tests;
#[cfg(test)]
mod tests;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Page {
    key: String,
    effect_id: String,
}

struct Rules {
    shelf_id: String,
    reach_milli: u64,
    experiment_cost: u32,
    lifetime_ticks: u64,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) enum Knowledge {
    Candidate,
    Identified(Receipt),
}

pub(crate) struct Shelf {
    page: Page,
    rules: Rules,
    origin_tick: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Receipt {
    tick: u64,
    cargo_before: u32,
    cargo_after: u32,
}

impl Shelf {
    fn new(origin_tick: u64, page: Page, rules: Rules) -> Self {
        Self {
            page,
            rules,
            origin_tick,
        }
    }

    // Both the rule observation and the authoritative reach check use this prop.
    fn location(&self, session: &Session) -> Result<(String, Position), String> {
        let prop = travel_map::world_map(session.simulation_version)["props"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| {
                p["id"] == self.rules.shelf_id
                    && matches!(p["asset"].as_str(), Some("bookcase-u" | "bookcase-v"))
            })
            .ok_or("unknown shelf")?;
        let room_id = prop["roomId"].as_str().ok_or("missing shelf room")?;
        let position = serde_json::from_value(prop["position"].clone())
            .map_err(|_| "invalid shelf position")?;
        Ok((room_id.to_owned(), position))
    }

    fn check_reach(&self, session: &Session, actor: &Actor, shelf_id: &str) -> Result<(), String> {
        if shelf_id != self.rules.shelf_id {
            return Err("unknown shelf".into());
        }
        let (room_id, position) = self.location(session)?;
        if room_id != actor.room_id
            || travel::distance(actor.world_position, position) > self.rules.reach_milli
        {
            return Err("out of reach".into());
        }
        Ok(())
    }

    pub(crate) fn scan(
        &self,
        s: &mut Session,
        owner: &str,
        id: &str,
        shelf_id: &str,
    ) -> Result<Page, String> {
        let (_, actor) = s.actor(owner, id)?;
        self.check_reach(s, &actor, shelf_id)?;
        s.shelf_knowledge
            .entry(owner.into())
            .or_insert(Knowledge::Candidate);
        s.manual_actions.insert(actor.id, s.tick);
        Ok(self.page.clone())
    }

    pub(crate) fn identify(
        &self,
        s: &mut Session,
        owner: &str,
        id: &str,
        shelf_id: &str,
    ) -> Result<Receipt, String> {
        let knowledge = s.shelf_knowledge.get(owner).ok_or("scan first")?;
        if matches!(knowledge, Knowledge::Identified(_)) {
            return Err("already identified".into());
        }
        let (entity, actor) = s.actor(owner, id)?;
        self.check_reach(s, &actor, shelf_id)?;
        let cargo_after = actor
            .cargo
            .checked_sub(self.rules.experiment_cost)
            .ok_or("insufficient cargo")?;
        let receipt = Receipt {
            tick: s.tick,
            cargo_before: actor.cargo,
            cargo_after,
        };
        s.world.get_mut::<Actor>(entity).unwrap().cargo = cargo_after;
        s.shelf_knowledge
            .insert(owner.into(), Knowledge::Identified(receipt));
        s.manual_actions.insert(actor.id, s.tick);
        Ok(receipt)
    }

    // None means unknown; an identified but expired effect reads as zero.
    fn remaining_ticks(&self, s: &Session, owner: &str, page: &Page) -> Option<u64> {
        (page == &self.page
            && matches!(s.shelf_knowledge.get(owner), Some(Knowledge::Identified(_))))
        .then(|| {
            self.rules
                .lifetime_ticks
                .saturating_sub(s.tick - self.origin_tick)
        })
    }
}
