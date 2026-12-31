//! Long-running strategic seasons. A table owns the whole shared floor, not a
//! collection of independent four-seat expeditions.
mod archive;
mod checkpoint;
mod combat;
mod compiler;
mod disk;
mod economy;
mod hex;
mod hub;
mod logistics;
mod objectives;
mod ops;
mod orders;
mod routes;
mod rules;
mod schedule;
mod score;
mod sight;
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
    let schedule = schedule::Schedule::new(&profile, capacity).expect("season schedule");
    let hub = hub::Hub::open(directory, schedule, store.shutdown.subscribe())
        .await
        .expect("restore seasons");
    (routes::router(hub.clone()), hub)
}
