use super::{economy::Tech, orders::Order, sight::Index, world::World};
use std::collections::BTreeMap;

impl World {
    /// Resolve hits from a single pre-movement frame. A unit that falls can still land its blow.
    pub fn fight(&mut self, orders: &BTreeMap<String, Order>) -> BTreeMap<String, &'static str> {
        let index = Index::new(self);
        let mut blocked = BTreeMap::new();
        let mut hits: BTreeMap<String, BTreeMap<String, u32>> = BTreeMap::new();
        for (id, order) in orders {
            let Order::Attack(target) = order else {
                continue;
            };
            let a = &self.actors[id];
            let Some(b) = self.actors.get(target) else {
                blocked.insert(id.clone(), "invalidTarget");
                continue;
            };
            if a.owner == b.owner || b.hp == 0 {
                blocked.insert(id.clone(), "invalidTarget");
            } else if a.room_id != b.room_id {
                blocked.insert(id.clone(), "outOfRange");
            } else if b.room_id == self.teams[&b.owner].player.home {
                blocked.insert(id.clone(), "baseProtected");
            } else if !super::hall::lines::clear_shot(index.at(a.room_id), a, b) {
                blocked.insert(id.clone(), "cover");
            } else {
                let power = if a.role == "guard" { 25 } else { 15 };
                let power = power + 2 * self.teams[&a.owner].economy.level(Tech::Combat);
                *hits
                    .entry(target.clone())
                    .or_default()
                    .entry(a.owner.clone())
                    .or_default() += power;
            }
        }
        for (room, site) in &self.sites {
            if site.tower == 0 {
                continue;
            }
            let Some(owner) = site.owner.as_ref() else {
                continue;
            };
            if let Some(target) = index
                .at(*room)
                .iter()
                .filter(|a| &a.owner != owner && super::hall::lines::tower_shot(index.at(*room), a))
                .min_by_key(|a| a.hp)
            {
                *hits
                    .entry(target.id.clone())
                    .or_default()
                    .entry(owner.clone())
                    .or_default() += 20;
            }
        }
        for (id, damage) in hits {
            let a = self.actors.get_mut(&id).unwrap();
            a.hp = a.hp.saturating_sub(damage.values().sum());
            if a.hp == 0 {
                a.state = "downed".into();
                a.revive_at = Some(self.tick + 8);
                a.cargo = 0;
                let source = damage.iter().max_by_key(|(_, power)| *power).unwrap().0;
                let winner = self.teams.get_mut(source).unwrap();
                winner.report.defeats += 1;
                winner.player.score += 5;
                winner.record(self.tick, "defeat", format!("击倒 {id}，得 5 分"));
                let team = self.teams.get_mut(&a.owner).unwrap();
                if a.role == "scout" {
                    team.economy.trip = None;
                }
                team.record(self.tick, "downed", format!("{id} 倒地，8 拍后从据点返回"));
            }
        }
        blocked
    }

    pub fn recover(&mut self) {
        for a in self.actors.values_mut() {
            let home = self.teams[&a.owner].player.home;
            if a.revive_at == Some(self.tick) {
                a.room_id = home;
                a.hall_step = None;
                a.hp = a.max_hp;
                a.revive_at = None;
                a.state = "idle".into();
            } else if a.room_id == home && a.hp > 0 {
                a.hp = (a.hp + 10).min(a.max_hp);
            } else if self.tick.is_multiple_of(10)
                && a.hp > 0
                && a.hp < a.max_hp
                && self.sites.get(&a.room_id).and_then(|s| s.owner.as_ref()) == Some(&a.owner)
            {
                let team = self.teams.get_mut(&a.owner).unwrap();
                a.hp += team.economy.support(a.max_hp - a.hp);
            }
        }
    }
}
