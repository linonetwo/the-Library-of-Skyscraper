//! Long-running strategic seasons. A table owns the whole shared floor, not a
//! collection of independent four-seat expeditions.
mod archive;
mod combat;
mod compiler;
mod disk;
mod hex;
mod hub;
mod logistics;
mod ops;
mod orders;
mod routes;
mod rules;
mod schedule;
mod sight;
#[cfg(test)]
mod tests;
mod turn;
mod view;
mod world;

use crate::store::Store;
use axum::Router;
use std::path::PathBuf;

pub async fn router(directory: PathBuf, store: &Store) -> Router<Store> {
    let profile = std::env::var("ARENA_SEASON_PROFILE").unwrap_or_else(|_| "short".into());
    let capacity: usize = std::env::var("ARENA_SEASON_CAPACITY")
        .unwrap_or_else(|_| "256".into())
        .parse()
        .expect("ARENA_SEASON_CAPACITY must be a positive seat count");
    let shard = std::env::var("ARENA_SEASON_SHARD")
        .unwrap_or_else(|_| "0".into())
        .parse()
        .expect("ARENA_SEASON_SHARD must be an unsigned 16-bit integer");
    let schedule = schedule::Schedule::new(&profile, capacity)
        .expect("season schedule")
        .on_shard(shard);
    let hub = hub::Hub::open(directory, schedule, store.shutdown.subscribe())
        .await
        .expect("restore seasons");
    routes::router(hub)
}
