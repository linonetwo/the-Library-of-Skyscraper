use serde::{Deserialize, Serialize};
use skyscraper_arena_server::{Replay, Session, SessionCheckpoint};
use std::{
    collections::BTreeMap,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::PathBuf,
    sync::Mutex,
};

#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum SavedSession {
    Current {
        checkpoint: Box<SessionCheckpoint>,
    },
    Legacy {
        replay: Box<Replay>,
        tokens: BTreeMap<String, String>,
    },
}

impl SavedSession {
    fn restore(self) -> Result<Session, String> {
        match self {
            Self::Current { checkpoint } => Session::from_checkpoint(*checkpoint),
            Self::Legacy { replay, tokens } => {
                let mut session = Session::from_replay(&replay)?;
                session.tokens = tokens;
                Ok(session)
            }
        }
    }
}

pub struct Persistence {
    directory: PathBuf,
    archive_lock: Mutex<()>,
}

impl Persistence {
    pub fn open(directory: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&directory)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&directory, fs::Permissions::from_mode(0o700))?;
        }
        Ok(Self {
            directory,
            archive_lock: Mutex::new(()),
        })
    }

    pub fn restore(&self) -> io::Result<BTreeMap<String, Session>> {
        let mut sessions = BTreeMap::new();
        for entry in fs::read_dir(&self.directory)? {
            let path = entry?.path();
            if path.extension().is_none_or(|extension| extension != "json") {
                continue;
            }
            let restore = || -> io::Result<Session> {
                let bytes = fs::read(&path)?;
                let mut document: serde_json::Value = serde_json::from_slice(&bytes)?;
                let saved: SavedSession = if let Some(reference) =
                    document.pointer_mut("/checkpoint/towerBinding/source")
                    && let Some(hash) = reference.get("archiveHash").and_then(|h| h.as_str())
                {
                    let identity_hash = hash.to_owned();
                    let map = fs::read(self.map_path(&identity_hash)?).map_err(|e| {
                        io::Error::other(format!("tower map archive {identity_hash}: {e}"))
                    })?;
                    *reference = serde_json::from_slice(&map)?;
                    if document
                        .pointer("/checkpoint/towerBinding/identity/geometryHash")
                        .and_then(|h| h.as_str())
                        != Some(&identity_hash)
                    {
                        return Err(io::Error::other(
                            "tower map archive reference disagrees with checkpoint identity",
                        ));
                    }
                    serde_json::from_value(document)?
                } else {
                    serde_json::from_slice(&bytes)?
                };
                saved.restore().map_err(io::Error::other)
            };
            let session = restore()
                .map_err(|error| io::Error::other(format!("{}: {error}", path.display())))?;
            sessions.insert(session.id.clone(), session);
        }
        Ok(sessions)
    }

    pub fn save(&self, session: &mut Session) -> io::Result<()> {
        let saved = SavedSession::Current {
            checkpoint: Box::new(session.checkpoint()),
        };
        let bytes = if session.tower_map().is_some() {
            let mut document = serde_json::to_value(&saved)?;
            let (map, identity) = session.tower_map().expect("bound tower session");
            self.archive(map, &identity.geometry_hash)?;
            document["checkpoint"]["towerBinding"]["source"] = serde_json::json!({
                "archiveHash":identity.geometry_hash
            });
            serde_json::to_vec(&document)?
        } else {
            serde_json::to_vec(&saved)?
        };
        let path = self.directory.join(format!("{}.json", session.id));
        let pending = path.with_extension("pending");
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&pending)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        fs::rename(pending, &path)?;
        #[cfg(unix)]
        if session.tower_map().is_some() {
            fs::File::open(&self.directory)?.sync_all()?;
        }
        Ok(())
    }

    fn map_path(&self, hash: &str) -> io::Result<PathBuf> {
        if hash.len() != 64
            || !hash
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err(io::Error::other("invalid tower map archive hash"));
        }
        Ok(self
            .directory
            .join("tower-map-archive")
            .join(format!("{hash}.json")))
    }

    fn archive(
        &self,
        map: &skyscraper_arena_server::tower::asset::TowerMap,
        hash: &str,
    ) -> io::Result<()> {
        use skyscraper_arena_server::tower::identity::{canonical_bytes, geometry_hash};
        let _guard = self
            .archive_lock
            .lock()
            .map_err(|_| io::Error::other("tower map archive lock poisoned"))?;
        let path = self.map_path(hash)?;
        match fs::read(&path) {
            Ok(bytes) => {
                let archived = serde_json::from_slice(&bytes)?;
                if geometry_hash(&archived).map_err(io::Error::other)? != hash {
                    return Err(io::Error::other("tower map archive hash mismatch"));
                }
                return Ok(());
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
        let parent = path.parent().expect("archive directory");
        fs::create_dir_all(parent)?;
        let pending = path.with_extension("pending");
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&pending)?;
        let value = serde_json::to_value(map)?;
        file.write_all(&canonical_bytes(&value).map_err(io::Error::other)?)?;
        file.sync_all()?;
        fs::rename(pending, &path)?;
        #[cfg(unix)]
        fs::File::open(parent)?.sync_all()?;
        Ok(())
    }
}
