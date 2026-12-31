use super::*;
use tokio::time::timeout;
mod cadence;
mod rotation;
mod traffic;

#[tokio::test]
async fn shutdown_reports_failure_but_finishes_other_seasons() {
    let dir = std::env::temp_dir().join(format!("flush-all-{}", uuid::Uuid::new_v4()));
    let schedule = Schedule::new("test", 4).unwrap();
    let (_stop, shutdown) = watch::channel(true);
    let hub = Hub::open(dir.clone(), schedule, shutdown).await.unwrap();
    for start in [0, 120] {
        let mut world = World::new(schedule.current(start), start);
        world.join("private".into());
        world.advance(Default::default());
        hub.register(Game::from_world(world)).await;
    }
    std::fs::create_dir(hub.disk.root.join("test-120.pending")).unwrap();
    assert!(hub.flush().await.is_err());
    assert_eq!(hub.disk.load("test-0").unwrap().world.tick, 1);
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn failed_seal_stays_live_until_retry_and_rotation() {
    let dir = std::env::temp_dir().join(format!("seal-retry-{}", uuid::Uuid::new_v4()));
    let schedule = Schedule::new("test", 4).unwrap();
    let (_stop, shutdown) = watch::channel(true);
    let hub = Hub::open(dir.clone(), schedule, shutdown).await.unwrap();
    let mut world = World::new(schedule.current(0), 0);
    world.join("private".into());
    world.tick = 599;
    hub.register(Game::from_world(world)).await;
    let table = hub.table("test-0").await.unwrap();
    let pending = hub.disk.root.join("test-0.result-pending");
    std::fs::create_dir(&pending).unwrap();
    assert!(tick(&table, &hub.workers, &hub.disk, 600).await.is_err());
    assert!(table.ops.lock().unwrap().unsaved);
    assert!(!hub.disk.sealed("test-0"));
    hub.rotate(720).await.unwrap();
    let live = hub.table("test-0").await.unwrap();
    let card = live.game.read().await.world.report_for("p1");
    std::fs::remove_dir(pending).unwrap();
    assert!(tick(&table, &hub.workers, &hub.disk, 720).await.unwrap());
    hub.rotate(720).await.unwrap();
    assert!(hub.live("test-0").await.is_none());
    assert_eq!(
        hub.disk
            .results("test-0")
            .unwrap()
            .personal("private")
            .unwrap(),
        card
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn failed_input_snapshot_marks_recovery_until_the_same_tick_is_saved() {
    use crate::seasons::ops::Admission;
    let dir = std::env::temp_dir().join(format!("edit-retry-{}", uuid::Uuid::new_v4()));
    let disk = Arc::new(Disk::open(dir.clone()).unwrap());
    let mut world = World::new(Schedule::new("test", 4).unwrap().current(0), 1);
    world.join("private".into());
    let table = Table {
        game: Arc::new(RwLock::new(Game::from_world(world))),
        writer: Default::default(),
        checkpoint: Default::default(),
        ops: Default::default(),
    };
    let pending = dir.join("test-0.pending");
    std::fs::create_dir(&pending).unwrap();
    {
        let _writer = table.writer.lock().await;
        let mut durable = table.checkpoint.lock().await;
        let game = table.game.write().await;
        assert!(table.save_before_edit(&disk, &game, &mut durable).is_err());
        assert_eq!(*durable, 0);
        let ops = table.ops.lock().unwrap();
        assert_eq!(ops.admission(&game.world, 1, false), Admission::Recovering);
        let mut metrics = String::new();
        ops.metrics(&game.world, 1, false, &mut metrics);
        assert!(metrics.contains("checkpoint_errors_total{season=\"test-0\"} 1\n"));
        assert!(metrics.contains("ready{season=\"test-0\"} 0\n"));
    }
    std::fs::remove_dir(pending).unwrap();
    tick(&table, &ScriptWorkers::for_seasons(), &disk, 2)
        .await
        .unwrap();
    assert_eq!(disk.load("test-0").unwrap().world.tick, 1);
    assert!(!table.ops.lock().unwrap().unsaved);
    std::fs::remove_dir_all(dir).unwrap();
}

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
