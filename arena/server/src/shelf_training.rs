//! One training shelf. No commands, snapshots or replay operations use this state.
use crate::{Actor, Position, Session, travel, travel_map};
use std::collections::BTreeMap;

mod tests;

#[derive(Clone, Debug, PartialEq)]
struct Page {
    key: String,
    effect_id: String,
}

struct Rules {
    shelf_id: String,
    reach_milli: u64,
    experiment_cost: u32,
    lifetime_ticks: u64,
}

#[derive(PartialEq)]
enum Knowledge {
    Candidate,
    Identified,
}

struct Shelf {
    page: Page,
    rules: Rules,
    origin_tick: u64,
    teams: BTreeMap<String, Knowledge>,
}

#[derive(Debug, PartialEq)]
struct Receipt {
    tick: u64,
    cargo_before: u32,
    cargo_after: u32,
}

impl Shelf {
    fn new(session: &Session, page: Page, rules: Rules) -> Self {
        Self {
            page,
            rules,
            origin_tick: session.tick,
            teams: BTreeMap::new(),
        }
    }

    fn check_reach(&self, session: &Session, actor: &Actor) -> Result<(), String> {
        let prop = travel_map::world_map(session.simulation_version)["props"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| {
                p["id"] == self.rules.shelf_id
                    && matches!(p["asset"].as_str(), Some("bookcase-u" | "bookcase-v"))
            })
            .ok_or("unknown shelf")?;
        let position: Position = serde_json::from_value(prop["position"].clone()).unwrap();
        if prop["roomId"] != actor.room_id
            || travel::distance(actor.world_position, position) > self.rules.reach_milli
        {
            return Err("out of reach".into());
        }
        Ok(())
    }

    fn scan(&mut self, s: &mut Session, owner: &str, id: &str) -> Result<Page, String> {
        let (_, actor) = s.actor(owner, id)?;
        self.check_reach(s, &actor)?;
        self.teams
            .entry(owner.into())
            .or_insert(Knowledge::Candidate);
        s.manual_actions.insert(actor.id, s.tick);
        Ok(self.page.clone())
    }

    fn identify(&mut self, s: &mut Session, owner: &str, id: &str) -> Result<Receipt, String> {
        let knowledge = self.teams.get(owner).ok_or("scan first")?;
        if *knowledge == Knowledge::Identified {
            return Err("already identified".into());
        }
        let (entity, actor) = s.actor(owner, id)?;
        self.check_reach(s, &actor)?;
        let cargo_after = actor
            .cargo
            .checked_sub(self.rules.experiment_cost)
            .ok_or("insufficient cargo")?;
        s.world.get_mut::<Actor>(entity).unwrap().cargo = cargo_after;
        self.teams.insert(owner.into(), Knowledge::Identified);
        s.manual_actions.insert(actor.id, s.tick);
        Ok(Receipt {
            tick: s.tick,
            cargo_before: actor.cargo,
            cargo_after,
        })
    }

    // None means unknown; an identified but expired effect reads as zero.
    fn remaining_ticks(&self, s: &Session, owner: &str, page: &Page) -> Option<u64> {
        (page == &self.page && self.teams.get(owner) == Some(&Knowledge::Identified)).then(|| {
            self.rules
                .lifetime_ticks
                .saturating_sub(s.tick - self.origin_tick)
        })
    }
}
