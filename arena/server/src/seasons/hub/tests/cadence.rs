//! Opt-in, accelerated capacity probe. All tables compete for one production pool.
use super::*;
use crate::seasons::turn::Change;
use skyscraper_arena_server::{PublishedScript, SourceProject};

pub(super) async fn example() -> PublishedScript {
    let source = include_str!("../../../../../script-sdk/examples/season-pages.ts");
    let project = SourceProject {
        files: BTreeMap::from([("main.ts".into(), source.into())]),
        entry: None,
    };
    let result = crate::script_toolchain::compile_project(&project)
        .await
        .unwrap();
    assert!(result["bundle"].is_object(), "{}", result["diagnostics"]);
    PublishedScript {
        project,
        bundle: result["bundle"].clone(),
    }
}

async fn wave(
    table: Table,
    pool: ScriptWorkers,
    disk: Arc<Disk>,
    time: u64,
) -> (u64, u128, u128, usize) {
    let start = Instant::now();
    let _writer = table.writer.lock().await;
    tick(&table, &pool, &disk, time).await.unwrap();
    let simulation = start.elapsed().as_millis();
    let durable = *table.checkpoint.lock().await;
    let elapsed = start.elapsed().as_millis();
    let game = table.game.read().await;
    assert_eq!(game.world.tick, game.world.season.tick_at(time));
    assert_eq!(durable, game.world.tick);
    let failed = game
        .world
        .teams
        .values()
        .filter(|t| t.program.as_ref().is_some_and(|p| p.last_error.is_some()))
        .count();
    let scripts = table.ops.lock().unwrap().script_millis();
    (scripts, simulation, elapsed, failed)
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "opt-in release capacity probe: ARENA_WAVE_SEATS, TS toolchain and V8 runner"]
async fn official_cadence() {
    let Ok(seats) = std::env::var("ARENA_WAVE_SEATS") else {
        return;
    };
    let seats: usize = seats.parse().unwrap();
    let turns: u64 = std::env::var("ARENA_WAVE_TURNS")
        .unwrap_or("12".into())
        .parse()
        .unwrap();
    let schedule = Schedule::new("official", seats).unwrap();
    let at = schedule.interval * 8;
    let step = schedule.current(at).tick_seconds;
    let dir = std::env::temp_dir().join(format!("waves-{}", uuid::Uuid::new_v4()));
    let disk = Arc::new(Disk::open(dir.clone()).unwrap());
    let pool = ScriptWorkers::for_seasons();
    let script = example().await;
    let tables: Vec<_> = (0..9)
        .map(|index| {
            let mut world = World::new(schedule.current(index * schedule.interval), at);
            for index in 0..seats {
                let owner = world.join(format!("seat-{index}"));
                world.apply(Change::Publish(owner, Box::new(script.clone())));
            }
            Table {
                checkpoint: Arc::new(Mutex::new(world.tick)),
                game: Arc::new(RwLock::new(Game::from_world(world))),
                ops: Default::default(),
                writer: Default::default(),
            }
        })
        .collect();
    println!(
        "tables=9 seats={seats} workers={} tick_seconds={step}",
        pool.capacity()
    );
    let mut errors = 0;
    for turn in 1..=turns {
        let start = Instant::now();
        let mut wave_tasks = tokio::task::JoinSet::new();
        for t in &tables {
            wave_tasks.spawn(wave(
                t.clone(),
                pool.clone(),
                disk.clone(),
                at + turn * step,
            ));
        }
        let mut scripts = 0;
        let mut sim = 0;
        let mut saved = 0;
        let mut failed = 0;
        while let Some(result) = wave_tasks.join_next().await {
            let (v, s, d, e) = result.unwrap();
            scripts = scripts.max(v);
            sim = sim.max(s);
            saved = saved.max(d);
            failed += e;
        }
        errors += failed;
        println!(
            "wave={turn} scripts_ms={scripts} sim_ms={sim} durable_ms={saved} wall_ms={} failed={failed}",
            start.elapsed().as_millis()
        );
    }
    for t in &tables {
        let game = t.game.read().await;
        let restored = disk.load(&game.world.season.id).unwrap();
        assert_eq!(restored.world.tick, game.world.tick);
        assert_eq!(restored.world.teams.len(), seats);
    }
    std::fs::remove_dir_all(dir).unwrap();
    assert_eq!(errors, 0);
}
