use super::{schedule::Phase, world::World};
use serde::Serialize;
use serde_json::{Value, json};

#[derive(Clone, Serialize)]
pub struct Standing<'a> {
    pub(super) id: &'a str,
    bot: bool,
    score: u32,
    pub(super) rank: usize,
}

impl World {
    pub fn summary(&self) -> Value {
        let mut summary = json!(self.season);
        summary.as_object_mut().unwrap().remove("objectiveRules");
        summary["phase"] = json!(self.phase());
        summary["tick"] = json!(self.tick);
        summary["players"] = json!(self.teams.len());
        summary["bots"] = json!(self.teams.len() - self.tickets.len());
        summary
    }

    pub fn standings(&self) -> Vec<Standing<'_>> {
        let mut list: Vec<_> = self
            .teams
            .values()
            .map(|t| Standing {
                id: t.player.id.as_str(),
                bot: t.player.id.starts_with("bot-"),
                score: t.player.score,
                rank: 0,
            })
            .collect();
        list.sort_by_key(|s| std::cmp::Reverse(s.score));
        let mut previous = None;
        let mut rank = 0;
        for (i, s) in list.iter_mut().enumerate() {
            if previous != Some(s.score) {
                rank = i + 1;
            }
            s.rank = rank;
            previous = Some(s.score);
        }
        list
    }

    pub fn state(&self, owner: &str) -> Value {
        let team = &self.teams[owner];
        let sight = self.sight(owner);
        let standings = self.standings();
        let script = team.program.as_ref().map(|p| {
            json!({
                "sourceHash":p.script.bundle["sourceHash"], "publishedAtTick":p.published,
                "lastError":p.last_error
            })
        });
        let result = if self.phase() == Phase::Settled {
            let rank = standings.iter().find(|s| s.id == owner).unwrap().rank;
            Some(json!({"rank":rank, "score":team.player.score,"report":team.report}))
        } else {
            None
        };
        let mut state = json!({
            "season":self.summary(), "player":team.player, "events":team.events,
            "economy":team.economy_view(),
            "ink":team.ink.status(),
            "blink":self.blink_view(owner),
            "tasks":team.task_view(None),
            "pages":self.pages_view(owner),
            "objectives":team.objective_views(&self.season, self.tick),
            "rooms":sight.rooms, "actors":sight.actors, "standings":standings,
            "script":script, "report":team.report, "result":result,
        });
        if let Some(bolt) = self.bolt_view(owner) {
            state["folioBolt"] = bolt;
        }
        if self.nets.is_some() {
            state["slowNet"] = self.net_view(owner);
        }
        state
    }
}
