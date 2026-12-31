//! One immutable observation per published team. Only `World::advance` commits results.
use super::{
    economy::Study,
    world::{Program, Team, World},
};
use crate::script_worker::ScriptWorkers;
use futures_util::{StreamExt, stream::FuturesUnordered};
use serde_json::{Map, Value};
use skyscraper_arena_server::ScriptIntent;
use std::{collections::BTreeMap, time::Duration};
use tokio::time::timeout;

mod context;
mod decision;
pub(super) mod preview;
#[cfg(test)]
mod tests;

#[derive(Debug, Default)]
pub struct Outcome {
    pub intents: Vec<ScriptIntent>,
    pub study: Option<Study>,
    /// Full replacement after a valid patch; `None` leaves previous memory intact.
    pub memory: Option<Map<String, Value>>,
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
        let request = self.request(world.tick, &sight);
        // A team's position in the roster must not eat its execution time.
        // V8 enforces 100ms of its own; also bound IPC and runner startup.
        match timeout(Duration::from_millis(350), workers.execute(&request)).await {
            Ok(Ok(response)) => self
                .decode(&sight, response)
                .unwrap_or_else(|e| Outcome::failed(&e)),
            Ok(Err(message)) => Outcome::failed(&message),
            Err(_) => Outcome::failed("season script worker timeout"),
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
