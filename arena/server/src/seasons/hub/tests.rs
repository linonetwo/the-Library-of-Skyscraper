use super::*;
use tokio::time::timeout;

#[tokio::test]
async fn delayed_flush_coalesces_new_ticks_and_settles_at_the_final_turn() {
    let dir = std::env::temp_dir().join(format!("slow-disk-{}", uuid::Uuid::new_v4()));
    let disk = Arc::new(Disk::open(dir.clone()).unwrap());
    let mut world = World::new(Schedule::new("test", 4).unwrap().current(0), 0);
    world.join("private".into());
    let table = Table {
        game: Arc::new(RwLock::new(Game::from_world(world))),
        writer: Default::default(),
        checkpoint: Default::default(),
        ops: Default::default(),
    };
    let workers = ScriptWorkers::for_seasons();
    let delayed = table.checkpoint.lock().await;
    for now in 1..=8 {
        timeout(Duration::from_secs(2), tick(&table, &workers, &disk, now))
            .await
            .unwrap()
            .unwrap();
    }
    assert_eq!(table.game.read().await.world.tick, 8);
    assert!(disk.ids().unwrap().is_empty());
    drop(delayed);
    tick(&table, &workers, &disk, 9).await.unwrap();
    assert_eq!(*table.checkpoint.lock().await, 9);
    assert_eq!(disk.load("test-0").unwrap().world.tick, 9);
    table.game.write().await.world.tick = 599;
    assert!(tick(&table, &workers, &disk, 600).await.unwrap());
    assert_eq!(disk.load("test-0").unwrap().world.phase(), Phase::Settled);
    drop(disk);
    std::fs::remove_dir_all(dir).unwrap();
}
