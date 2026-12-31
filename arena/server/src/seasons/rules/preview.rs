use super::{Job, Program, World};
use crate::script_worker::ScriptWorkers;
use serde_json::{Value, json};
use skyscraper_arena_server::{PublishedScript, ScriptAction};

#[cfg(test)]
mod tests;

/// A team's slice of one frame. The read lock is released before either
/// script starts. No clock, opponent plans, tickets or disk are attached.
pub struct Preview {
    frame: World,
    player: String,
}

impl Preview {
    pub fn capture(world: &World, owner: &str) -> Self {
        let sight = world.sight(owner);
        let mut frame = World::new(world.season.clone(), world.season.opens_at);
        frame.tick = world.tick;
        frame.layout = world.layout.clone();
        frame.nets = world.nets.clone();
        // Preserve the frozen capability without copying live flights or private cues.
        frame.bolts = world.bolts.as_ref().map(|_| Default::default());
        frame.resource_pve = super::super::pve::ResourcePoint::preview(&sight);
        // Reuse the save projection for this one team (excluding transient worker state).
        frame.teams.insert(
            owner.into(),
            serde_json::from_value(json!(world.teams[owner])).unwrap(),
        );
        frame.actors = sight
            .actors
            .into_iter()
            .filter(|a| a.owner != super::super::pve::OWNER)
            .map(|a| (a.id.clone(), a.clone()))
            .collect();
        frame.sites = sight
            .rooms
            .into_iter()
            .filter_map(|r| world.sites.get(&r.id).cloned().map(|site| (r.id, site)))
            .collect();
        Self {
            frame,
            player: owner.into(),
        }
    }

    async fn project(&self, script: Option<&Program>, workers: &ScriptWorkers) -> Value {
        let team = &self.frame.teams[&self.player];
        let Some(program) = script else {
            return json!({"preset":team.player.plan.preset, "orders":self.frame.orders(&Default::default()),
                "tasks":team.task_view(None)});
        };
        let job = Job {
            owner: &self.player,
            team,
            program,
        };
        let outcome = job.execute(&self.frame, workers).await;
        let mut result = json!({
            "sourceHash":program.script.bundle["sourceHash"],
            "error":outcome.error,
            "tasks":team.task_view(outcome.tasks.as_ref()),
            "memoryBytes":serde_json::to_vec(outcome.memory.as_ref().unwrap_or(&program.memory)).unwrap().len(),
        });
        if outcome.error.is_none() {
            if !outcome.chants.is_empty() {
                result["chants"] = json!(outcome.chants.iter().filter_map(|c| {
                    let ScriptAction::Cast {skill_id, ..} = outcome.intents.get(c.intent_index)?.action else { return None };
                    Some(json!({
                    "actorId":c.actor_id,"targetId":c.target_id,"intentIndex":c.intent_index,
                    "skillId":skill_id,"skillSourceHash":c.skill_source_hash,"reason":c.failure_for(skill_id),
                    "steps":c.steps,
                }))}).collect::<Vec<_>>());
            }
            result["orders"] = json!(self.frame.orders(&[(self.player.clone(), outcome)].into()));
        }
        result
    }

    pub async fn compare(&self, script: PublishedScript, workers: &ScriptWorkers) -> Value {
        let online = self.frame.teams[&self.player].program.as_ref();
        let same = online.filter(|p| p.script.bundle["sourceHash"] == script.bundle["sourceHash"]);
        let candidate = Program {
            memory: same.map(|p| p.memory.clone()).unwrap_or_default(),
            published: same.map_or(self.frame.tick, |p| p.published),
            last_error: None,
            script,
        };
        let (active, draft) = tokio::join!(
            self.project(online, workers),
            self.project(Some(&candidate), workers),
        );
        json!({"tick":self.frame.tick,"active":active,"draft":draft})
    }
}
