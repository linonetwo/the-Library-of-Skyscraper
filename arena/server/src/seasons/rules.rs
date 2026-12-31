//! One immutable observation per published team. Only `World::advance` commits results.
use super::{
    economy::Study,
    world::{Program, Team, World},
};
use crate::script_worker::ScriptWorkers;
use futures_util::{StreamExt, stream::FuturesUnordered};
use serde_json::{Map, Value};
use skyscraper_arena_server::ScriptIntent;
use std::collections::BTreeMap;

mod context;
mod decision;
mod plans;
pub(super) mod preview;
#[cfg(test)]
mod tests;

#[derive(Debug, Default)]
pub struct Outcome {
    pub intents: Vec<ScriptIntent>,
    pub chants: Vec<skyscraper_arena_server::ChantRecord>,
    pub study: Option<Study>,
    pub invoke: Option<super::pages::Invocation>,
    /// Full replacement after a valid patch; `None` leaves previous memory intact.
    pub memory: Option<Map<String, Value>>,
    pub tasks: Option<skyscraper_arena_server::script_state::TaskQueue>,
    pub error: Option<String>,
}

impl Outcome {
    fn failed(message: &str) -> Self {
        Self {
            error: Some(message.chars().take(512).collect()),
            ..Self::default()
        }
    }
}

#[derive(Clone, Copy)]
struct Job<'a> {
    owner: &'a str,
    team: &'a Team,
    program: &'a Program,
}

impl Job<'_> {
    fn max_intents(self) -> usize {
        self.team.actors.len() * 2
    }

    async fn execute(self, world: &World, workers: &ScriptWorkers) -> Outcome {
        let sight = world.sight(self.owner);
        let request = self.request(world, &sight);
        match workers.execute_season(&request).await {
            Ok(response) => self
                .decode_in(world, &sight, response)
                .unwrap_or_else(|e| Outcome::failed(&e)),
            Err(message) => Outcome::failed(&message),
        }
    }
}

fn scheduled(world: &World) -> Vec<Job<'_>> {
    let mut jobs: Vec<_> = world
        .teams
        .iter()
        .filter_map(|(owner, team)| {
            Some(Job {
                owner,
                team,
                program: team.program.as_ref()?,
            })
        })
        .collect();
    // Alternate the head of the queue. Presets never occupy a worker.
    if !jobs.is_empty() {
        let offset = world.tick as usize % jobs.len();
        jobs.rotate_left(offset);
    }
    jobs
}

pub async fn run(world: &World, workers: &ScriptWorkers) -> BTreeMap<String, Outcome> {
    // Completion order is irrelevant: the simulation consumes a sorted decision set.
    let mut pending = FuturesUnordered::new();
    let mut results = BTreeMap::new();
    for job in scheduled(world) {
        pending.push(async move { (job.owner.to_owned(), job.execute(world, workers).await) });
        if pending.len() == workers.capacity() {
            let (owner, outcome) = pending.next().await.unwrap();
            results.insert(owner, outcome);
        }
    }
    while let Some((owner, outcome)) = pending.next().await {
        results.insert(owner, outcome);
    }
    results
}
