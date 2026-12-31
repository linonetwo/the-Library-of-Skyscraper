use super::{
    disk::{Disk, Game},
    identity::Identity,
    ops::Operations,
    rules,
    schedule::{Phase, Schedule},
    world::World,
};
use crate::{
    script_worker::ScriptWorkers,
    store::{Error, error},
};
use axum::http::StatusCode;
use std::{
    collections::BTreeMap,
    io,
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{Mutex, RwLock, watch};

#[cfg(test)]
mod tests;

#[derive(Clone)]
pub struct Table {
    pub game: Arc<RwLock<Game>>,
    pub ops: Arc<std::sync::Mutex<Operations>>,
    // Rule edits and turns share one order. Observers can read a consistent frame
    // while V8 is working or the checkpoint is being flushed.
    pub writer: Arc<Mutex<()>>,
    // The durable tick. A single background flush holds this gate, never the
    // simulation lock. An input waits for it before appending to the journal.
    pub checkpoint: Arc<Mutex<u64>>,
}

impl Table {
    // Startup seals restored results before registration. During play the
    // durable tick reaches the final tick only after Disk::save also sealed it.
    pub(super) fn can_retire(&self, world: &World) -> bool {
        world.phase() == Phase::Settled
            && (world.teams.is_empty()
                || self
                    .checkpoint
                    .try_lock()
                    .is_ok_and(|tick| *tick == world.tick))
    }
}

#[derive(Clone)]
pub struct Hub {
    layout: Arc<super::hall::Layout>,
    tables: Arc<RwLock<BTreeMap<String, Table>>>,
    pub(super) identity: Identity,
    pub disk: Arc<Disk>,
    pub schedule: Schedule,
    pub compiler: Arc<super::compiler::Compiler>,
    pub(super) workers: ScriptWorkers,
    pub previews: ScriptWorkers,
    shutdown: watch::Receiver<bool>,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

impl Hub {
    pub async fn open(
        directory: PathBuf,
        schedule: Schedule,
        shutdown: watch::Receiver<bool>,
    ) -> io::Result<Self> {
        let disk = Disk::open(directory.join("seasons").join(schedule.namespace()))?;
        let hub = Self {
            identity: Identity::open(&disk.root)?,
            layout: Arc::new(super::hall::Layout::configured()?),
            tables: Default::default(),
            disk: Arc::new(disk),
            schedule,
            compiler: Default::default(),
            workers: ScriptWorkers::for_seasons(),
            previews: ScriptWorkers::default(),
            shutdown,
        };
        let time = now();
        for id in hub.disk.ids()? {
            if schedule.past_retention(&id, time) && hub.disk.sealed(&id) {
                continue;
            }
            let mut game = match hub.disk.load(&id) {
                Ok(game) => game,
                Err(e) if schedule.past_retention(&id, time) => {
                    eprintln!("season {id}: archived checkpoint requires repair: {e}");
                    continue;
                }
                Err(e) => return Err(e),
            };
            if game.world.teams.is_empty() {
                game.world.tick = game.world.season.tick_at(time);
            }
            hub.disk.seal(&game.world)?;
            if game.world.phase() != Phase::Settled
                || time < game.world.season.ends_at + schedule.interval
            {
                hub.register(game).await;
            }
        }
        hub.rotate(time).await?;
        let calendar = hub.clone();
        tokio::spawn(async move {
            let mut shutdown = calendar.shutdown.clone();
            let mut next = calendar.schedule.current(time).opens_at + calendar.schedule.interval;
            loop {
                tokio::select! {
                    _=shutdown.changed()=>break,
                    _=tokio::time::sleep(Duration::from_secs(next.saturating_sub(now())))=>{},
                }
                let time = now();
                next = match calendar.rotate(time).await {
                    Ok(()) => calendar.schedule.current(time).opens_at + calendar.schedule.interval,
                    Err(e) => {
                        eprintln!("season opening: {e}");
                        time + 5
                    }
                };
            }
        });
        Ok(hub)
    }

    async fn rotate(&self, time: u64) -> io::Result<()> {
        let season = self.schedule.current(time);
        if !self.tables.read().await.contains_key(&season.id) {
            let mut world = World::new(season, time);
            world.layout = (*self.layout).clone();
            // Only brand new test tables. A restored game keeps its original rule and clock.
            world.configure_pve(
                std::env::var("ARENA_SEASON_RESOURCE_PVE").as_deref() == Ok("1"),
                std::env::var("ARENA_SEASON_PVE").as_deref() == Ok("1"),
            );
            if world.pve_mobile() && std::env::var("ARENA_SEASON_FOLIO_BOLT").as_deref() == Ok("1")
            {
                world.bolts = Some(Default::default());
            }
            // An invitation may outlive the process, even before the first seat.
            let disk = self.disk.clone();
            let game = tokio::task::spawn_blocking(move || {
                let game = Game::from_world(world);
                disk.save(&game)?;
                Ok::<_, io::Error>(game)
            })
            .await??;
            self.register(game).await;
        }
        self.tables.write().await.retain(|_, table| {
            let Ok(game) = table.game.try_read() else {
                return true;
            };
            time < game.world.season.ends_at + self.schedule.interval
                || !table.can_retire(&game.world)
        });
        Ok(())
    }

    async fn register(&self, game: Game) {
        let id = game.world.season.id.clone();
        let table = Table {
            checkpoint: Arc::new(Mutex::new(game.world.tick)),
            game: Arc::new(RwLock::new(game)),
            ops: Default::default(),
            writer: Default::default(),
        };
        self.tables.write().await.insert(id.clone(), table.clone());
        let disk = self.disk.clone();
        let workers = self.workers.clone();
        let mut shutdown = self.shutdown.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(250));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                tokio::select! { _=shutdown.changed()=>break, _=interval.tick()=>{} }
                let _writer = table.writer.lock().await;
                if *shutdown.borrow() {
                    break;
                }
                match tick(&table, &workers, &disk, now()).await {
                    Ok(true) => break,
                    Ok(false) => {}
                    Err(err) => eprintln!("season {id}: {err}"),
                }
            }
        });
    }

    pub async fn table(&self, id: &str) -> Result<Table, Error> {
        self.live(id)
            .await
            .ok_or_else(|| error(StatusCode::NOT_FOUND, "赛季已归档"))
    }

    pub async fn live(&self, id: &str) -> Option<Table> {
        self.tables.read().await.get(id).cloned()
    }

    pub async fn list(&self) -> Vec<Table> {
        self.tables.read().await.values().rev().cloned().collect()
    }

    // Called with the writer lock. Resolve the turn due at input time with the
    // old roster and rules, even if the request beat the periodic wakeup.
    pub async fn before_edit(&self, table: &Table, time: u64) -> io::Result<()> {
        let game = table.game.read().await;
        let due = game.world.season.tick_at(time) == game.world.tick + 1;
        drop(game);
        if due && !table.ops.lock().unwrap().unsaved {
            tick(table, &self.workers, &self.disk, time).await?;
        }
        Ok(())
    }
}

async fn tick(
    table: &Table,
    workers: &ScriptWorkers,
    disk: &Arc<Disk>,
    time: u64,
) -> io::Result<bool> {
    let game = table.game.read().await;
    let world = &game.world;
    let target = world.season.tick_at(time);
    let retry = table.ops.lock().unwrap().unsaved;
    if target <= world.tick && !retry {
        return Ok(world.phase() == Phase::Settled);
    }
    if world.teams.is_empty() && !retry {
        let done = world.season.phase(target) == Phase::Settled;
        drop(game);
        table.game.write().await.world.tick = target;
        return Ok(done);
    }
    let turns = if retry {
        0
    } else {
        target.saturating_sub(world.tick).min(8)
    };
    drop(game);
    for _ in 0..turns {
        let started = Instant::now();
        let decisions = rules::run(&table.game.read().await.world, workers).await;
        let scripts = started.elapsed();
        let count = decisions.len();
        let failed = decisions.values().filter(|d| d.error.is_some()).count();
        let mut game = table.game.write().await;
        game.world.advance(decisions);
        table
            .ops
            .lock()
            .unwrap()
            .turn(&game.world, started.elapsed(), scripts, count, failed);
    }
    table.checkpoint(disk, retry).await
}
