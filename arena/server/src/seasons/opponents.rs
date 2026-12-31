use super::{
    hex::Hex,
    schedule::Phase,
    sight::Kind,
    world::{Plan, Preset, World},
};

impl World {
    /// Reserve no extra seats at startup. Form the missing teams once, after
    /// the first group arrives. AI seats have no browser login or private ticket.
    pub fn fill_roster(&mut self) {
        if self.fill_at != Some(self.tick) {
            return;
        }
        self.fill_at = None;
        let missing = self.season.minimum_teams.saturating_sub(self.teams.len());
        for i in 0..missing {
            let id = format!("bot-{}", i + 1);
            self.spawn_team(id.clone());
            let plan = &mut self.teams.get_mut(&id).unwrap().player.plan;
            plan.preset = match i % 3 {
                0 => Preset::Expand,
                1 => Preset::Gather,
                _ => Preset::Defend,
            };
        }
    }

    pub fn update_opponents(&mut self) {
        if !self.tick.is_multiple_of(6) {
            return;
        }
        let plans: Vec<_> = self
            .teams
            .keys()
            .filter(|id| id.starts_with("bot-"))
            .map(|id| (id.clone(), self.opponent_plan(id)))
            .collect();
        for (id, plan) in plans {
            self.teams.get_mut(&id).unwrap().player.plan = plan;
        }
    }

    fn opponent_plan(&self, owner: &str) -> Plan {
        let team = &self.teams[owner];
        let mut plan = team.player.plan;
        let home = team.player.home;
        let sight = self.sight(owner);
        let intruder = sight
            .actors
            .iter()
            .filter(|a| a.owner != owner && a.room_id.distance(home) <= 1)
            .min_by_key(|a| a.room_id.distance(home));
        if let Some(intruder) = intruder {
            plan.target = Some(intruder.room_id);
            return plan;
        }
        plan.target = match plan.preset {
            Preset::Defend => Some(home),
            Preset::Gather => sight
                .rooms
                .iter()
                .filter(|r| r.kind == Kind::Resource && r.resources > 0)
                .min_by_key(|r| (r.id.distance(home), std::cmp::Reverse(r.resources)))
                .map(|r| r.id),
            Preset::Expand if self.phase() == Phase::Conflict => None,
            Preset::Expand => sight
                .rooms
                .iter()
                .filter(|r| matches!(r.kind, Kind::Resource | Kind::Shelf))
                .filter(|r| {
                    r.id.distance(home) <= if self.phase() == Phase::Opening { 2 } else { 4 }
                })
                .min_by_key(|r| {
                    (
                        r.owner == Some(owner),
                        r.id.distance(Hex::default()),
                        r.id.distance(home),
                    )
                })
                .map(|r| r.id),
        };
        plan
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seasons::schedule::Schedule;
    fn table() -> World {
        World::new(Schedule::new("short", 16).unwrap().current(0), 0)
    }

    #[test]
    fn seats_fill_once_and_play_via_regular_orders_after_restore() {
        let mut world = table();
        world.join("first".into());
        for _ in 0..5 {
            world.advance(Default::default());
        }
        world.join("second".into());
        assert_eq!(world.teams.len(), 2);
        let mut world: World =
            serde_json::from_slice(&serde_json::to_vec(&world).unwrap()).unwrap();
        world.advance(Default::default());
        assert_eq!(world.teams.len(), 4);
        assert_eq!(world.tickets.len(), 2);
        assert_eq!(world.summary()["bots"], 2);
        for _ in 0..30 {
            world.advance(Default::default());
        }
        assert_eq!(
            world.state("p1")["standings"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|s| s["bot"] == true)
                .count(),
            2
        );
        assert!(world.teams["bot-2"].report.delivered > 0);
        assert!(world.teams["bot-1"].report.captures > 0);
        world.join("late".into());
        assert_eq!(world.teams.len(), 5);
    }

    #[test]
    fn full_roster_and_official_schedule_add_no_bots() {
        let mut world = table();
        for i in 0..4 {
            world.join(i.to_string());
        }
        for _ in 0..7 {
            world.advance(Default::default());
        }
        assert_eq!(world.teams.len(), 4);
        assert_eq!(
            Schedule::new("official", 256)
                .unwrap()
                .current(0)
                .minimum_teams,
            0
        );
    }
}
