use super::{
    economy::{LOAD, Tech},
    hex::Hex,
    orders::Order,
    score::{Reason, SiteIncome},
    sight::{Index, Kind},
    world::World,
};
use std::collections::{BTreeMap, BTreeSet};

impl World {
    pub fn act(&mut self, orders: BTreeMap<String, Order>) -> BTreeMap<String, &'static str> {
        let mut blocked = BTreeMap::new();
        let mut presence = BTreeMap::<Hex, BTreeSet<&str>>::new();
        for a in self.actors.values().filter(|a| a.hp > 0) {
            presence.entry(a.room_id).or_default().insert(&a.owner);
        }
        let contested: BTreeSet<_> = presence
            .into_iter()
            .filter(|(_, owners)| owners.len() > 1)
            .map(|(room, _)| room)
            .collect();
        // Rotate first access to the last unit of a shared stockpile.
        let mut queue: Vec<_> = orders.into_iter().collect();
        if queue.is_empty() {
            return blocked;
        }
        let start = self.tick as usize % queue.len();
        queue.rotate_left(start);
        for (id, order) in queue {
            let a = &self.actors[&id];
            if a.hp == 0 {
                continue;
            }
            let pos = a.room_id;
            if let Order::Page(shelf, action) = order {
                if let Some(reason) = self.read_page(&id, shelf, action) {
                    blocked.insert(id, reason);
                }
                continue;
            }
            if let Order::Study(room, tech) = order {
                if let Some(reason) = self.study(&id, room, tech, contested.contains(&pos)) {
                    blocked.insert(id, reason);
                }
                continue;
            }
            let mut block = |reason| {
                blocked.insert(id.clone(), reason);
                "blocked"
            };
            let can_claim = self.can_claim(pos) && !contested.contains(&pos);
            let stock = self.room(pos).resources;
            let a = self.actors.get_mut(&id).unwrap();
            let team = self.teams.get_mut(&a.owner).unwrap();
            let at_home = pos == team.player.home;
            a.state = match order {
                Order::Climb(goal) => a.walk_to(goal),
                Order::Move(to) if to != pos => {
                    a.room_id = pos.step(to);
                    "moving"
                }
                Order::Gather | Order::LoadForStudy(..)
                    if stock > 0 && a.cargo < a.cargo_capacity =>
                {
                    let limit = if let Order::LoadForStudy(shelf, tech) = order {
                        team.economy.trip = Some((shelf, tech));
                        LOAD.saturating_sub(a.cargo)
                    } else {
                        if a.role == "scout" {
                            team.economy.trip = None;
                        }
                        5
                    };
                    let amount = stock.min(limit).min(a.cargo_capacity - a.cargo);
                    a.cargo += amount;
                    let site = self.sites.entry(pos).or_default();
                    site.depleted = 40 - stock + amount;
                    site.harvested_at = self.tick;
                    "gathering"
                }
                Order::Deliver if at_home && a.cargo > 0 => {
                    if a.role == "scout" {
                        team.economy.trip = None;
                    }
                    team.player.materials += a.cargo;
                    team.economy.deposit(a.cargo);
                    team.award(
                        &self.season,
                        self.tick,
                        Reason::Delivery,
                        a.cargo,
                        Some(id.clone()),
                    );
                    team.record(
                        self.tick,
                        "deliver",
                        format!("{id} 运回 {} 份材料", a.cargo),
                    );
                    a.cargo = 0;
                    "delivering"
                }
                Order::Attack(_) => "attacking",
                Order::Cast(_) if !team.ink.locked(a, self.tick + 1) => "blocked",
                Order::Cast(_) | Order::Channel => {
                    if team.ink.casting() {
                        "casting"
                    } else {
                        "recovering"
                    }
                }
                Order::Claim if can_claim => {
                    let site = self.sites.entry(pos).or_default();
                    if site.owner.as_ref() == Some(&a.owner) {
                        "holding"
                    } else if site.tower > 0 {
                        site.tower = site.tower.saturating_sub(25);
                        "sieging"
                    } else {
                        if let Some(previous) = site.owner.replace(a.owner.clone()) {
                            let event = format!("失去 ({}, {}) 的控制权", pos.0, pos.1);
                            self.teams
                                .get_mut(&previous)
                                .unwrap()
                                .record(self.tick, "lost", event);
                        }
                        let team = self.teams.get_mut(&a.owner).unwrap();
                        team.report.captures += 1;
                        team.record(self.tick, "claim", format!("控制 ({}, {})", pos.0, pos.1));
                        "claiming"
                    }
                }
                Order::Build | Order::Repair => {
                    let Some(site) = self
                        .sites
                        .get_mut(&pos)
                        .filter(|s| s.owner.as_ref() == Some(&a.owner))
                    else {
                        a.state = block("notControlled").into();
                        continue;
                    };
                    match order {
                        Order::Build if site.tower == 0 && team.player.materials >= 20 => {
                            team.player.materials -= 20;
                            site.tower = 100;
                            team.record(
                                self.tick,
                                "build",
                                format!("在 ({}, {}) 建成防御塔，消耗 20 份材料", pos.0, pos.1),
                            );
                            "building"
                        }
                        Order::Repair
                            if (1..100).contains(&site.tower) && team.player.materials >= 2 =>
                        {
                            team.player.materials -= 2;
                            let repair = 25 + 10 * team.economy.level(Tech::Construction);
                            site.tower = (site.tower + repair).min(100);
                            "repairing"
                        }
                        Order::Build if site.tower != 0 => block("towerExists"),
                        Order::Repair if !(1..100).contains(&site.tower) => block("noDamagedTower"),
                        _ => block("materials"),
                    }
                }
                Order::Wait | Order::Move(_) => "idle",
                Order::Claim if contested.contains(&pos) => block("contested"),
                Order::Claim => block("claimLocked"),
                Order::Deliver => block(if at_home { "emptyCargo" } else { "notAtHome" }),
                Order::Gather | Order::LoadForStudy(..) => block(if stock == 0 {
                    "noResources"
                } else {
                    "cargoFull"
                }),
                Order::Study(..) | Order::Page(..) => unreachable!(),
            }
            .into();
        }
        blocked
    }

    pub fn accrue(&mut self) {
        if !self.tick.is_multiple_of(10) {
            return;
        }
        let index = Index::new(self);
        let mut income = BTreeMap::<&str, (SiteIncome, u32, u32)>::new();
        for (&hex, site) in &self.sites {
            let Some(owner) = &site.owner else { continue };
            let kind = self.kind(hex);
            let present = index.at(hex);
            let contested = present.iter().any(|a| a.owner != *owner);
            let guarded = self.season.control == super::schedule::Control::Guarded;
            if guarded
                && (contested || (kind != Kind::Base && site.tower == 0 && present.is_empty()))
            {
                continue;
            }
            let points = match kind {
                Kind::Base => 0,
                Kind::Core => 50,
                Kind::Shelf => 10,
                Kind::Resource => 5,
                Kind::Hall if guarded => 0,
                Kind::Hall => 2,
            };
            let (score, compute, flow) = income.entry(owner).or_default();
            score.add(kind, hex, points);
            if contested {
                continue;
            }
            *compute += u32::from(kind == Kind::Base) + u32::from(site.tower > 0);
            if matches!(kind, Kind::Shelf | Kind::Core) {
                *flow += if kind == Kind::Core { 3 } else { 1 };
                score.add(
                    kind,
                    hex,
                    2 * self.teams[owner].economy.level(Tech::Catalog),
                );
            }
        }
        for (owner, (points, compute, flow)) in income {
            let team = self.teams.get_mut(owner).unwrap();
            team.economy.income(compute, flow);
            // Income closes the decision tick, even at a phase boundary.
            points.settle(team, &self.season, self.tick.saturating_sub(1));
        }
    }
}
