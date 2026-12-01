//! Owner-only training routes and durable checkpoints, isolated from match saves.
use crate::store::{Error, Store, bearer, error};
use axum::{
    Json, Router,
    extract::{Extension, Path},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use skyscraper_arena_server::tower::trial::{Operation, TrialSession, held_trial};
use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex},
};
use uuid::Uuid;

#[derive(Clone)]
pub struct TrialStore {
    directory: Arc<PathBuf>,
    sessions: Arc<Mutex<BTreeMap<String, TrialSession>>>,
}

impl TrialStore {
    pub fn open(directory: PathBuf) -> io::Result<Self> {
        let geometry = held_trial();
        fs::create_dir_all(&directory)?;
        let mut sessions = BTreeMap::new();
        for entry in fs::read_dir(&directory)? {
            let path = entry?.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            let session: TrialSession =
                serde_json::from_reader(File::open(&path)?).map_err(io::Error::other)?;
            if Uuid::parse_str(&session.id).is_err()
                || path.file_stem().and_then(|s| s.to_str()) != Some(&session.id)
            {
                return Err(io::Error::other("invalid tower checkpoint identity"));
            }
            session.validate(geometry).map_err(io::Error::other)?;
            sessions.insert(session.id.clone(), session);
        }
        Ok(Self {
            directory: Arc::new(directory),
            sessions: Arc::new(Mutex::new(sessions)),
        })
    }

    pub async fn advance(&self) -> io::Result<()> {
        let store = self.clone();
        tokio::task::spawn_blocking(move || {
            let mut sessions = store
                .sessions
                .lock()
                .map_err(|_| io::Error::other("tower store lock"))?;
            let mut failure = None;
            for session in sessions.values_mut().filter(|session| session.is_moving()) {
                let mut next = session.clone();
                if next.advance() {
                    match store.save(&next) {
                        Ok(()) => *session = next,
                        Err(error) => failure = Some(error),
                    }
                }
            }
            failure.map_or(Ok(()), Err)
        })
        .await
        .map_err(io::Error::other)?
    }

    fn save(&self, session: &TrialSession) -> io::Result<()> {
        let pending = self.directory.join(format!("{}.pending", session.id));
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&pending)?;
        serde_json::to_writer(&mut file, session).map_err(io::Error::other)?;
        file.flush()?;
        file.sync_all()?;
        fs::rename(
            &pending,
            self.directory.join(format!("{}.json", session.id)),
        )?;
        #[cfg(unix)]
        File::open(FsPath::new(&*self.directory))?.sync_all()?;
        Ok(())
    }
}

pub fn routes(app: Router<Store>, trial: Option<TrialStore>) -> Router<Store> {
    let Some(trial) = trial else {
        return app;
    };
    app.merge(
        Router::new()
            .route("/api/training/tower-m1a/sessions", post(create))
            .route("/api/training/tower-m1a/sessions/{id}/state", get(state))
            .route(
                "/api/training/tower-m1a/sessions/{id}/operations",
                post(operation),
            )
            .layer(axum::middleware::map_response(no_store))
            .layer(Extension(trial)),
    )
}

async fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response
}
fn storage_error(reason: impl std::fmt::Display) -> Error {
    eprintln!("Tower checkpoint error: {reason}");
    error(StatusCode::SERVICE_UNAVAILABLE, "tower storage unavailable")
}

async fn create(Extension(store): Extension<TrialStore>) -> Result<Response, Error> {
    tokio::task::spawn_blocking(move || {
        let id = Uuid::new_v4().to_string();
        let token = Uuid::new_v4().to_string();
        let geometry = held_trial();
        let session = TrialSession::new(id.clone(), token.clone(), geometry);
        let snapshot = session.snapshot(geometry);
        let mut sessions = store.sessions.lock().map_err(|_| storage_error("tower store lock"))?;
        store.save(&session).map_err(storage_error)?;
        sessions.insert(id.clone(), session);
        Ok((StatusCode::CREATED, Json(json!({
            "sessionId":id, "actorId":snapshot["actors"][0]["id"], "token":token, "snapshot":snapshot,
        }))).into_response())
    }).await.map_err(storage_error)?
}

fn access(
    store: &TrialStore,
    id: &str,
    token: &str,
    op: Option<Operation>,
) -> Result<Json<Value>, Error> {
    let mut sessions = store
        .sessions
        .lock()
        .map_err(|_| storage_error("tower store lock"))?;
    // Missing resources and wrong tokens get the same response.
    let session = sessions
        .get_mut(id)
        .filter(|s| !token.is_empty() && s.owner_token == token)
        .ok_or_else(|| {
            error(
                StatusCode::UNAUTHORIZED,
                "valid tower owner bearer token required",
            )
        })?;
    let geometry = held_trial();
    if let Some(op) = op {
        let mut next = session.clone();
        if next
            .apply(op, geometry)
            .map_err(|m| error(StatusCode::CONFLICT, m))?
        {
            store.save(&next).map_err(storage_error)?;
            *session = next;
        }
    }
    Ok(Json(session.snapshot(geometry)))
}

async fn state(
    Extension(store): Extension<TrialStore>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, Error> {
    let token = bearer(&headers).to_string();
    tokio::task::spawn_blocking(move || access(&store, &id, &token, None))
        .await
        .map_err(storage_error)?
}

async fn operation(
    Extension(store): Extension<TrialStore>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(op): Json<Operation>,
) -> Result<Json<Value>, Error> {
    let token = bearer(&headers).to_string();
    tokio::task::spawn_blocking(move || access(&store, &id, &token, Some(op)))
        .await
        .map_err(storage_error)?
}
