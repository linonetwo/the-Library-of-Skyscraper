use super::{economy::Tech, orders::Order, score::Reason, sight::Index, world::World};
use std::collections::BTreeMap;

impl World {
    /// Resolve hits from a single pre-movement frame. A unit that falls can still land its blow.
    pub fn fight(&mut self, orders: &BTreeMap<String, Order>) -> BTreeMap<String, &'static str> {
        let index = Index::combat(self);
        let mut blocked = BTreeMap::new();
        let mut volley = super::hall::impacts::Volley::default();
        for (id, order) in orders {
            let Order::Attack(target) = order else {
                continue;
            };
            let a = &self.actors[id];
            let Some(b) = self.combatant(target) else {
                blocked.insert(id.clone(), "invalidTarget");
                continue;
            };
            if a.owner == b.owner || b.hp == 0 {
                blocked.insert(id.clone(), "invalidTarget");
            } else if a.room_id != b.room_id {
                blocked.insert(id.clone(), "outOfRange");
            } else if self
                .teams
                .get(&b.owner)
                .is_some_and(|t| b.room_id == t.player.home)
            {
                blocked.insert(id.clone(), "baseProtected");
            } else if !self.clear_shot(a, b) {
                blocked.insert(id.clone(), "cover");
            } else {
                let power = if a.role == "guard" { 25 } else { 15 };
                let power = power + 2 * self.teams[&a.owner].economy.level(Tech::Combat);
                volley.strike(self, a, b, power);
            }
        }
        for (room, site) in &self.sites {
            if site.tower == 0 {
                continue;
            }
            let Some(owner) = site.owner.as_ref() else {
                continue;
            };
            if let Some(target) = index.weakest_enemy(*room, owner, |a| self.tower_shot(a)) {
                volley.tower(owner, target);
            }
        }
        let pursuits = self.guard_attack(&index, &mut volley);
        self.release_spells(&mut volley, &mut blocked);
        for (id, damage) in self.impacts.finish(self.tick + 1, volley) {
            let total = damage.values().sum();
            if self
                .resource_pve
                .as_mut()
                .is_some_and(|point| point.apply_hit(&id, total, self.tick))
            {
                continue;
            }
            let a = self.actors.get_mut(&id).unwrap();
            a.hp = a.hp.saturating_sub(total);
            if a.hp == 0 {
                a.state = "downed".into();
                a.revive_at = Some(self.tick + 8);
                a.cargo = 0;
                let source = damage.iter().max_by_key(|(_, power)| *power).unwrap().0;
                if let Some(winner) = self.teams.get_mut(source) {
                    winner.award(&self.season, self.tick, Reason::Defeat, 5, Some(id.clone()));
                    winner.record(self.tick, "defeat", format!("击倒 {id}，得 5 分"));
                }
                let team = self.teams.get_mut(&a.owner).unwrap();
                if a.role == "scout" {
                    team.economy.trip = None;
                }
                team.record(self.tick, "downed", format!("{id} 倒地，8 拍后从据点返回"));
            }
        }
        self.pursue(pursuits);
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
