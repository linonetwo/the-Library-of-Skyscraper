use super::{
    hex::Hex,
    orders::Order,
    score::{Reason, SiteIncome},
    sight::Kind,
    world::World,
};
use std::collections::{BTreeMap, BTreeSet};

impl World {
    pub fn act(&mut self, orders: BTreeMap<String, Order>) {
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
            return;
        }
        let start = self.tick as usize % queue.len();
        queue.rotate_left(start);
        for (id, order) in queue {
            let a = &self.actors[&id];
            if a.hp == 0 {
                continue;
            }
            let pos = a.room_id;
            let can_claim = self.can_claim(pos) && !contested.contains(&pos);
            let stock = self.room(pos).resources;
            let a = self.actors.get_mut(&id).unwrap();
            let team = self.teams.get_mut(&a.owner).unwrap();
            let at_home = pos == team.player.home;
            a.state = match order {
                Order::Move(to) if to != pos => {
                    a.room_id = pos.step(to);
                    "moving"
                }
                Order::Gather if stock > 0 && a.cargo < a.cargo_capacity => {
                    let amount = stock.min(5).min(a.cargo_capacity - a.cargo);
                    a.cargo += amount;
                    let site = self.sites.entry(pos).or_default();
                    site.depleted = 40 - stock + amount;
                    site.harvested_at = self.tick;
                    "gathering"
                }
                Order::Deliver if at_home && a.cargo > 0 => {
                    team.player.materials += a.cargo;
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
                        a.state = "blocked".into();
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
                            site.tower = (site.tower + 25).min(100);
                            "repairing"
                        }
                        _ => "blocked",
                    }
                }
                Order::Wait | Order::Move(_) => "idle",
                _ => "blocked",
            }
            .into();
        }
    }

    pub fn accrue(&mut self) {
        if !self.tick.is_multiple_of(10) {
            return;
        }
        let mut income = BTreeMap::<&str, SiteIncome>::new();
        for (&hex, site) in &self.sites {
            let Some(owner) = &site.owner else { continue };
            let kind = self.kind(hex);
            let points = match kind {
                Kind::Base => 0,
                Kind::Core => 50,
                Kind::Shelf => 10,
                Kind::Resource => 5,
                Kind::Hall => 2,
            };
            income.entry(owner).or_default().add(kind, hex, points);
        }
        for (owner, points) in income {
            let team = self.teams.get_mut(owner).unwrap();
            // Income closes the decision tick, even at a phase boundary.
            points.settle(team, &self.season, self.tick.saturating_sub(1));
        }
    }
}
