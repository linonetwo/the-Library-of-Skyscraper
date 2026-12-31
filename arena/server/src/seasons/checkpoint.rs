use super::{disk::Disk, hub::Table, schedule::Phase};
use std::{io, sync::Arc, time::Instant};

impl Table {
    pub async fn checkpoint(&self, disk: &Arc<Disk>, retry: bool) -> io::Result<bool> {
        let game = self.game.clone().read_owned().await;
        let tick = game.world.tick;
        let settled = game.world.phase() == Phase::Settled;
        let mut durable = match self.checkpoint.clone().try_lock_owned() {
            Ok(lock) => lock,
            Err(_) if !settled => return Ok(false),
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
        if settled || retry {
            job.await.map_err(io::Error::other)??;
        }
        Ok(settled)
    }
}
