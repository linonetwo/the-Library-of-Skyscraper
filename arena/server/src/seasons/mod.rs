//! Long-running strategic seasons. A table owns the whole shared floor, not a
//! collection of independent four-seat expeditions.
mod archive;
mod checkpoint;
mod combat;
mod compiler;
mod disk;
mod economy;
mod hall;
mod hex;
mod history;
mod hub;
mod identity;
mod logistics;
mod objectives;
mod opponents;
mod ops;
mod orders;
mod pages;
mod pve;
mod routes;
mod rules;
mod schedule;
mod score;
mod script_health;
mod sight;
mod spells;
#[cfg(test)]
mod tests;
mod timeline;
mod turn;
mod view;
mod world;

use crate::store::Store;
use axum::Router;
use std::path::PathBuf;

pub async fn router(directory: PathBuf, store: &Store) -> (Router<Store>, hub::Hub) {
    let profile = std::env::var("ARENA_SEASON_PROFILE").unwrap_or_else(|_| "short".into());
    let capacity: usize = std::env::var("ARENA_SEASON_CAPACITY")
        .unwrap_or_else(|_| "256".into())
        .parse()
        .expect("ARENA_SEASON_CAPACITY must be a positive seat count");
    let shard = std::env::var("ARENA_SEASON_SHARD")
        .unwrap_or_else(|_| "0".into())
        .parse()
        .expect("ARENA_SEASON_SHARD must be an unsigned 16-bit integer");
    let mut schedule = schedule::Schedule::new(&profile, capacity)
        .expect("season schedule")
        .on_shard(shard);
    if let Ok(value) = std::env::var("ARENA_SEASON_MIN_TEAMS") {
        schedule = schedule.with_minimum(
            value
                .parse()
                .expect("ARENA_SEASON_MIN_TEAMS must be a team count"),
        );
    }
    let hub = hub::Hub::open(directory, schedule, store.shutdown.subscribe())
        .await
        .expect("restore seasons");
    (routes::router(hub.clone()), hub)
}
