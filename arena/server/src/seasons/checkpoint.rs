use super::{
    disk::{Disk, Game},
    hub::{Hub, Table},
    schedule::Phase,
};
use std::{io, sync::Arc, time::Instant};

impl Table {
    // The caller holds writer, checkpoint and the game write lock, in that order.
    pub(super) fn save_before_edit(
        &self,
        disk: &Disk,
        game: &Game,
        durable: &mut u64,
    ) -> io::Result<()> {
        if game.world.teams.is_empty() || *durable != game.world.tick {
            let started = Instant::now();
            let result = disk.save(game);
            self.ops
                .lock()
                .unwrap()
                .saved(started.elapsed(), result.is_ok());
            result?;
            *durable = game.world.tick;
        }
        Ok(())
    }

    pub async fn checkpoint(&self, disk: &Arc<Disk>, must_wait: bool) -> io::Result<bool> {
        let game = self.game.clone().read_owned().await;
        let tick = game.world.tick;
        let settled = game.world.phase() == Phase::Settled;
        let mut durable = match self.checkpoint.clone().try_lock_owned() {
            Ok(lock) => lock,
            Err(_) if !settled && !must_wait => return Ok(false),
            Err(_) => self.checkpoint.clone().lock_owned().await,
        };
        let disk = disk.clone();
        let ops = self.ops.clone();
        let job = tokio::task::spawn_blocking(move || {
            let started = Instant::now();
            let result = if settled {
                disk.save(&game)
            } else {
                let id = game.world.season.id.clone();
                let bytes = serde_json::to_vec(&*game);
                drop(game);
                bytes
                    .map_err(io::Error::other)
                    .and_then(|b| disk.store(&id, &b))
            };
            if result.is_ok() {
                *durable = tick;
            } else if let Err(e) = &result {
                eprintln!("season checkpoint at {tick}: {e}");
            }
            ops.lock().unwrap().saved(started.elapsed(), result.is_ok());
            result
        });
        if settled || must_wait {
            job.await.map_err(io::Error::other)??;
        }
        Ok(settled)
    }
}

impl Hub {
    // Called after admission stops. Wait for any in-flight turn/edit, then the
    // previous background write, and persist even the turns it coalesced.
    pub async fn flush(&self) -> io::Result<()> {
        let writes = self.list().await.into_iter().map(|table| async move {
            let _writer = table.writer.lock().await;
            let game = table.game.read().await;
            if game.world.teams.is_empty() || table.can_retire(&game.world) {
                return Ok(());
            }
            drop(game);
            table.checkpoint(&self.disk, true).await.map(|_| ())
        });
        // Different seasons have separate files. Don't cancel the others on error.
        futures_util::future::join_all(writes)
            .await
            .into_iter()
            .collect()
    }
}
