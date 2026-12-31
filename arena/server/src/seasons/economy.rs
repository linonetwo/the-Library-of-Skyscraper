//! Season research is team knowledge, independent of who controls the script.
//! Keep physical materials in the original player/actor balances. A delivery
//! and a trip to a shelf are separate, competing uses of a load.
use super::{
    hex::Hex,
    orders::Order,
    sight::Kind,
    world::{Actor, Team, World},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[cfg(test)]
mod tests;

const CAP: u32 = 60;
const MAX_LEVEL: u32 = 3;
pub const LOAD: u32 = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tech {
    Logistics,
    Construction,
    Catalog,
    Combat,
    Chant,
}

impl Tech {
    const ALL: [Self; 5] = [
        Self::Logistics,
        Self::Construction,
        Self::Catalog,
        Self::Combat,
        Self::Chant,
    ];
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Study {
    pub actor_id: String,
    pub room_id: Hex,
    pub tech: Tech,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cost {
    cargo: u32,
    supplies: u32,
    compute: u32,
    meme_flow: u32,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    tick: u64,
    actor_id: String,
    room_id: Hex,
    tech: Tech,
    level: u32,
    blocked_reason: Option<String>,
    spent: Cost,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Economy {
    supplies: u32,
    delivery_remainder: u32,
    compute: u32,
    meme_flow: u32,
    tech: BTreeMap<Tech, u32>,
    // The single preset scout's load, not a second balance. A different
    // assignment must finish delivery before picking up research material.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) trip: Option<(Hex, Tech)>,
    last_study: Option<Receipt>,
}

impl Economy {
    pub fn level(&self, tech: Tech) -> u32 {
        self.tech.get(&tech).copied().unwrap_or(0).min(MAX_LEVEL)
    }

    fn cost(&self, tech: Tech) -> Option<Cost> {
        let next = self.level(tech) + 1;
        (next <= MAX_LEVEL).then_some(Cost {
            cargo: LOAD,
            supplies: 1,
            compute: next,
            meme_flow: next,
        })
    }

    /// Reward only deposited cargo. Splitting a load does not round up.
    pub fn deposit(&mut self, cargo: u32) {
        let amount = self.delivery_remainder + cargo;
        self.supplies = CAP.min(self.supplies + amount / LOAD);
        self.delivery_remainder = amount % LOAD;
    }

    pub fn income(&mut self, compute: u32, flow: u32) {
        self.compute = CAP.min(self.compute + compute);
        self.meme_flow = CAP.min(self.meme_flow + flow);
    }

    pub(super) fn produce_supplies(&mut self, amount: u32) -> Result<(), &'static str> {
        if self.compute == 0 {
            return Err("compute");
        }
        if self.supplies + amount > CAP {
            return Err("suppliesFull");
        }
        self.compute -= 1;
        self.supplies += amount;
        Ok(())
    }

    /// A supply restores five HP at a held outpost. Chant training can spend
    /// one compute to help the same patient; never charge for overhealing.
    pub fn support(&mut self, missing: u32) -> u32 {
        if self.supplies == 0 || missing == 0 {
            return 0;
        }
        self.supplies -= 1;
        let chant = self.level(Tech::Chant);
        if chant != 0 && missing > 5 && self.compute > 0 {
            self.compute -= 1;
            missing.min(5 + 5 * chant)
        } else {
            missing.min(5)
        }
    }
}

impl Team {
    /// Only the authenticated team and its rule see costs and receipts.
    pub fn economy_view(&self) -> Value {
        let economy = &self.economy;
        let tech = Tech::ALL
            .map(|t| (t, economy.level(t)))
            .into_iter()
            .collect::<BTreeMap<_, _>>();
        let costs = Tech::ALL
            .map(|t| (t, economy.cost(t)))
            .into_iter()
            .collect::<BTreeMap<_, _>>();
        json!({
            "materials": self.player.materials,
            "supplies": economy.supplies,
            "compute": economy.compute,
            "memeFlow": economy.meme_flow,
            // This component is already part of player.score, never add it again.
            "catalogScore": self.report.control_score,
            "tech": tech, "costs": costs, "lastStudy": economy.last_study,
        })
    }
}

impl World {
    pub fn research_trip(&self, actor: &Actor) -> Option<Order> {
        let team = &self.teams[&actor.owner];
        let home = team.player.home;
        let plan = team.player.plan;
        let job = plan
            .study
            .filter(|&t| team.economy.level(t) < MAX_LEVEL)
            .map(|tech| {
                let shelf = plan
                    .target
                    .filter(|&p| home.distance(p) <= 2 && self.kind(p) == Kind::Shelf)
                    .unwrap_or(Hex(home.0, home.1 + 1));
                (shelf, tech)
            });
        if actor.cargo > 0 && team.economy.trip != job {
            return Some(if actor.room_id == home {
                Order::Deliver
            } else {
                Order::Move(home)
            });
        }
        let (shelf, tech) = job?;
        Some(if actor.cargo < LOAD {
            let stock = home
                .near(2)
                .filter(|&p| self.room(p).resources > 0)
                .min_by_key(|&p| (p.distance(actor.room_id), p.distance(shelf)));
            match stock {
                Some(p) if p == actor.room_id => Order::LoadForStudy(shelf, tech),
                Some(p) => Order::Move(p),
                None => Order::Wait,
            }
        } else if actor.room_id != shelf {
            Order::Move(shelf)
        } else if self.room(shelf).owner != Some(&actor.owner) {
            Order::Claim
        } else {
            Order::Study(shelf, tech)
        })
    }

    /// Called after simultaneous combat, before recovery and periodic income.
    pub fn study(
        &mut self,
        id: &str,
        room: Hex,
        tech: Tech,
        contested: bool,
    ) -> Option<&'static str> {
        let shelf = matches!(self.kind(room), Kind::Shelf | Kind::Core);
        let actor = self.actors.get_mut(id).unwrap();
        let team = self.teams.get_mut(&actor.owner).unwrap();
        let economy = &mut team.economy;
        let owner = self
            .sites
            .get(&actor.room_id)
            .and_then(|site| site.owner.as_ref());
        let result = match economy.cost(tech) {
            _ if actor.room_id != room || !shelf => Err("notAtShelf"),
            _ if contested => Err("contested"),
            _ if owner != Some(&actor.owner) => Err("notControlled"),
            None => Err("maxLevel"),
            Some(c) if actor.cargo < c.cargo => Err("cargo"),
            Some(c) if economy.supplies < c.supplies => Err("supplies"),
            Some(c) if economy.compute < c.compute => Err("compute"),
            Some(c) if economy.meme_flow < c.meme_flow => Err("memeFlow"),
            Some(cost) => Ok(cost),
        };
        let (blocked_reason, spent) = match result {
            Err(reason) => {
                actor.state = "blocked".into();
                (Some(reason), Cost::default())
            }
            Ok(cost) => {
                actor.cargo -= cost.cargo;
                if actor.role == "scout" {
                    economy.trip = None;
                }
                actor.state = "studying".into();
                economy.supplies -= cost.supplies;
                economy.compute -= cost.compute;
                economy.meme_flow -= cost.meme_flow;
                *economy.tech.entry(tech).or_default() += 1;
                if tech == Tech::Logistics {
                    for member in &team.actors {
                        self.actors.get_mut(member).unwrap().cargo_capacity += LOAD;
                    }
                }
                (None, cost)
            }
        };
        let level = economy.level(tech);
        economy.last_study = Some(Receipt {
            tick: self.tick,
            actor_id: id.into(),
            room_id: room,
            tech,
            level,
            blocked_reason: blocked_reason.map(str::to_owned),
            spent,
        });
        if blocked_reason.is_none() {
            if let Some(points) = &mut self.resource_pve {
                points.studied(self.tick, room, &self.season);
            }
            team.record(
                self.tick,
                "study",
                format!("{id} 完成研读，{tech:?} 达到 {level} 级"),
            );
        }
        blocked_reason
    }
}
