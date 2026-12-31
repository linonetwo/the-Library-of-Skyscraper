use super::{turn::Change, world::World};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::PathBuf,
};

/// One writer per schedule. An acknowledged admission or rule edit survives even
/// when the process exits between two simulation ticks.
pub struct Disk {
    pub(super) root: PathBuf,
    _lock: File,
}

#[derive(Serialize, Deserialize)]
pub struct Game {
    seq: u64,
    pub world: World,
}

impl Game {
    pub fn from_world(world: World) -> Self {
        Self { seq: 0, world }
    }
}

impl Disk {
    pub fn open(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        let lock = File::create(root.join("writer.lock"))?;
        lock.try_lock().map_err(io::Error::other)?;
        Ok(Self { root, _lock: lock })
    }

    pub fn ids(&self) -> io::Result<Vec<String>> {
        let mut ids = Vec::new();
        for item in fs::read_dir(&self.root)? {
            let name = item?.file_name();
            if let Some(id) = name.to_str().and_then(|n| n.strip_suffix(".json")) {
                ids.push(id.to_owned());
            }
        }
        Ok(ids)
    }

    pub fn load(&self, id: &str) -> io::Result<Game> {
        let mut game: Game =
            serde_json::from_slice(&fs::read(self.root.join(format!("{id}.json")))?)?;
        for team in game.world.teams.values_mut() {
            team.resume_scoring(game.world.tick);
        }
        let log = self.root.join(format!("{id}.log"));
        if log.exists() {
            let data = fs::read(&log)?;
            // Only a newline-terminated record was completely written.
            let end = data.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
            for row in data[..end]
                .split(|&b| b == b'\n')
                .filter(|line| !line.is_empty())
            {
                let (seq, change): (u64, Change) = serde_json::from_slice(row)?;
                if seq > game.seq {
                    game.world.apply(change);
                    game.seq = seq;
                }
            }
            if end < data.len() {
                OpenOptions::new()
                    .write(true)
                    .open(log)?
                    .set_len(end as u64)?;
            }
        }
        Ok(game)
    }

    pub fn edit(&self, game: &mut Game, change: Change) -> io::Result<String> {
        let id = &game.world.season.id;
        let log = self.root.join(format!("{id}.log"));
        let mut file = OpenOptions::new().create(true).append(true).open(log)?;
        let mut row = serde_json::to_vec(&(game.seq + 1, &change))?;
        row.push(b'\n');
        let start = file.metadata()?.len();
        if let Err(e) = file.write_all(&row).and_then(|_| file.sync_data()) {
            file.set_len(start)?;
            file.sync_all()?;
            return Err(e);
        }
        game.seq += 1;
        Ok(game.world.apply(change))
    }

    pub fn save(&self, game: &Game) -> io::Result<()> {
        self.store(&game.world.season.id, &serde_json::to_vec(game)?)?;
        self.seal(&game.world)
    }

    pub fn store(&self, id: &str, bytes: &[u8]) -> io::Result<()> {
        let pending = self.root.join(format!("{id}.pending"));
        let mut file = File::create(&pending)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(pending, self.root.join(format!("{id}.json")))?;
        #[cfg(unix)]
        File::open(&self.root)?.sync_all()?;
        let log = self.root.join(format!("{id}.log"));
        if log.exists() && fs::metadata(&log)?.len() > 0 {
            File::create(log)?.sync_all()?;
        }
        Ok(())
    }
}
