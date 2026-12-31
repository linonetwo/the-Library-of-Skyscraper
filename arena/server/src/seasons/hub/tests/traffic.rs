//! Real-time, loopback-only counterpart to the accelerated wave probe.
use super::*;
use crate::{
    seasons::{routes, turn::Change},
    store::Store,
};
use sha2::{Digest, Sha256};

async fn populate(dir: &std::path::Path, schedule: Schedule, seats: usize, prefix: &str) {
    let script = cadence::example().await;
    let disk = Disk::open(dir.join("seasons/official")).unwrap();
    let at = now();
    for age in 0..9 {
        let mut world = World::new(schedule.current(at - age * schedule.interval), at);
        for seat in 0..seats {
            let token = format!("{prefix}:{}:{seat}", world.season.id);
            let owner = world.join(format!("{:x}", Sha256::digest(token)));
            world.apply(Change::Publish(owner, Box::new(script.clone())));
        }
        disk.save(&Game::from_world(world)).unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "opt-in loopback HTTP and V8 traffic probe"]
async fn official_http_traffic() {
    let Ok(count) = std::env::var("ARENA_HTTP_SEATS") else {
        return;
    };
    let seats = count.parse::<usize>().unwrap();
    let schedule = Schedule::new("official", seats).unwrap();
    let dir = std::env::temp_dir().join(format!("traffic-{}", uuid::Uuid::new_v4()));
    let prefix = uuid::Uuid::new_v4().to_string();
    populate(&dir, schedule, seats, &prefix).await;
    let store = Store::open(dir.clone()).unwrap();
    let stop = store.shutdown.clone();
    let hub = Hub::open(dir.clone(), schedule, stop.subscribe())
        .await
        .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let router = routes::router(hub.clone()).with_state(store);
    let serving = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let result = tokio::process::Command::new("node")
        .arg("src/seasons/hub/tests/traffic.mjs")
        .arg(port.to_string())
        .env("ARENA_PROBE_PREFIX", prefix)
        .status()
        .await
        .unwrap();
    serving.abort();
    stop.send_replace(true);
    hub.flush().await.unwrap();
    let mut recovered = 0;
    for table in hub.list().await {
        let game = table.game.read().await;
        if game.world.teams.is_empty() {
            continue;
        }
        let restored = hub.disk.load(&game.world.season.id).unwrap();
        assert_eq!(restored.world.tick, game.world.tick);
        assert_eq!(restored.world.teams.len(), seats);
        assert_eq!(restored.world.tickets, game.world.tickets);
        recovered += 1;
    }
    println!("reloaded {recovered} worlds with {seats} teams each");
    assert_eq!(recovered, 9);
    drop(hub);
    std::fs::remove_dir_all(dir).unwrap();
    assert!(result.success());
}
