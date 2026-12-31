use axum::{
    Json, Router,
    extract::{
        Path, Query, State,
        ws::{Message, WebSocketUpgrade},
    },
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use skyscraper_arena_server::{Command, Mode, Session, pcg};
use std::time::Duration;
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

mod lifecycle;
mod manual_cast;
mod persistence;
mod replay_routes;
mod script_driver;
mod script_routes;
mod script_toolchain;
mod script_version_routes;
mod script_worker;
mod seasons;
mod store;
use store::{Error, Store, error};

#[derive(Deserialize)]
struct PcgQuery {
    from: Option<String>,
    to: Option<String>,
}

#[derive(Serialize)]
struct PcgPreview {
    #[serde(flatten)]
    map: pcg::Map,
    // Omitted when not requested, null when there is no route in this window.
    #[serde(skip_serializing_if = "Option::is_none")]
    route: Option<Option<Vec<String>>>,
}

async fn generate_pcg(
    Query(query): Query<PcgQuery>,
    Json(input): Json<pcg::Request>,
) -> Result<Json<PcgPreview>, Error> {
    tokio::task::spawn_blocking(move || {
        let map = input.generate()?;
        let route = query
            .from
            .zip(query.to)
            .map(|(from, to)| map.route(&from, &to).ok());
        Ok(PcgPreview { map, route })
    })
    .await
    .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "PCG worker failed"))?
    .map(Json)
    .map_err(|message| error(StatusCode::BAD_REQUEST, message))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Create {
    #[serde(default, rename = "scenarioId")]
    scenario_id: Option<skyscraper_arena_server::ScenarioId>,
    mode: Mode,
    seed: Option<u64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Credentials {
    session_id: String,
    player_id: String,
    token: String,
}
async fn create(
    State(store): State<Store>,
    Json(input): Json<Create>,
) -> Result<Json<Credentials>, Error> {
    let id = Uuid::new_v4().to_string();
    let token = Uuid::new_v4().to_string();
    let mut s = Session::new_scenario(
        id.clone(),
        input.mode,
        input.seed.unwrap_or(42),
        input
            .scenario_id
            .unwrap_or(skyscraper_arena_server::ScenarioId::FirstExpedition),
    );
    let player_id = s
        .join(token.clone())
        .map_err(|e| error(StatusCode::BAD_REQUEST, &e))?;
    store.insert(s).await;
    Ok(Json(Credentials {
        session_id: id,
        player_id,
        token,
    }))
}
async fn join(
    State(store): State<Store>,
    Path(id): Path<String>,
) -> Result<Json<Credentials>, Error> {
    let token = Uuid::new_v4().to_string();
    let player_id = store
        .edit_session(&id, |session| {
            if session.mode != Mode::Online {
                return Err(error(
                    StatusCode::FORBIDDEN,
                    "training sessions are private",
                ));
            }
            session
                .join(token.clone())
                .map_err(|message| error(StatusCode::BAD_REQUEST, &message))
        })
        .await?;
    Ok(Json(Credentials {
        session_id: id,
        player_id,
        token,
    }))
}
async fn state(
    State(store): State<Store>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<skyscraper_arena_server::Snapshot>, Error> {
    store
        .with_player(&id, &headers, |session, _| Ok(Json(session.snapshot())))
        .await
}
async fn shelf(
    State(store): State<Store>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<skyscraper_arena_server::ShelfView>, Error> {
    store
        .with_player(&id, &headers, |session, owner| {
            session
                .shelf_view(owner)
                .map(Json)
                .map_err(|e| error(StatusCode::BAD_REQUEST, &e))
        })
        .await
}
async fn command(
    State(store): State<Store>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(command): Json<Command>,
) -> Result<Json<skyscraper_arena_server::Snapshot>, Error> {
    store.command(&id, &headers, command).await.map(Json)
}
#[derive(Deserialize)]
struct WsAuth {
    token: String,
}
async fn ws(
    State(store): State<Store>,
    Path(id): Path<String>,
    Query(auth): Query<WsAuth>,
    upgrade: WebSocketUpgrade,
) -> Result<Response, Error> {
    store.with_token(&id, &auth.token, |_, _| Ok(())).await?;
    Ok(upgrade
        .on_upgrade(move |mut socket| async move {
            let mut interval = tokio::time::interval(Duration::from_millis(500));
            let mut shutdown = store.shutdown.subscribe();
            while !*shutdown.borrow() {
                tokio::select! {
                    _ = shutdown.changed() => {
                        let _ = socket.send(Message::Close(None)).await;
                        break;
                    },
                    _ = interval.tick() => {
                        let Ok(snapshot) = store
                            .with_session(&id, |session| Ok(session.snapshot()))
                            .await else { break };
                        let json = serde_json::to_string(&snapshot).unwrap();
                        if socket.send(Message::Text(json.into())).await.is_err() {
                            break;
                        }
                    },
                    message = socket.recv() => match message {
                        Some(Ok(Message::Ping(bytes))) => {
                            if socket.send(Message::Pong(bytes)).await.is_err() {
                                break;
                            }
                        },
                        Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                        _ => {}
                    }
                }
            }
        })
        .into_response())
}
#[tokio::main]
async fn main() {
    let directory = std::env::var_os("ARENA_DATA_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| "data".into());
    let store = Store::open(directory.clone()).expect("restore arena sessions");
    let (seasons, season_hub) = seasons::router(directory, &store).await;
    let port: u16 = std::env::var("ARENA_PORT")
        .unwrap_or_else(|_| "8787".into())
        .parse()
        .expect("ARENA_PORT must be a port number");
    let host = std::env::var("ARENA_BIND_ADDR").unwrap_or_else(|_| "0.0.0.0".into());
    let listener = lifecycle::listen(&host, port)
        .await
        .expect("bind arena port");
    let address = listener.local_addr().unwrap();
    let clock = lifecycle::start_clock(store.clone());
    let app = Router::new()
        .merge(seasons)
        .route(
            "/health",
            get(|| async {
                Json(serde_json::json!({"ok":true,"protocol":"arena.v1","tickMillis":500}))
            }),
        )
        .route("/api/pcg/generate", post(generate_pcg))
        .route("/api/sessions", post(create))
        .route("/api/sessions/{id}/join", post(join))
        .route("/api/sessions/{id}/state", get(state))
        .route("/api/sessions/{id}/shelf", get(shelf))
        .route("/api/sessions/{id}/replay", get(replay_routes::export))
        .route(
            "/api/sessions/{id}/replay/timeline",
            get(replay_routes::timeline),
        )
        .route("/api/sessions/{id}/commands", post(command))
        .route(
            "/api/sessions/{id}/scripts/state",
            get(script_routes::state),
        )
        .route(
            "/api/sessions/{id}/scripts/compile",
            post(script_routes::compile),
        )
        .route(
            "/api/sessions/{id}/scripts/preview",
            post(script_routes::preview),
        )
        .route(
            "/api/sessions/{id}/scripts/publish",
            post(script_routes::publish),
        )
        .route(
            "/api/sessions/{id}/scripts/disable",
            post(script_routes::disable),
        )
        .route(
            "/api/sessions/{id}/scripts/versions",
            get(script_version_routes::versions),
        )
        .route(
            "/api/sessions/{id}/scripts/versions/{hash}",
            get(script_version_routes::version),
        )
        .route(
            "/api/sessions/{id}/scripts/rollback",
            post(script_version_routes::rollback),
        )
        .route("/ws/{id}", get(ws))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
                .allow_methods([Method::GET, Method::POST, Method::OPTIONS]),
        )
        .with_state(store.clone());
    println!("Arena authority listening on http://{address}");
    let served = axum::serve(listener, app)
        .with_graceful_shutdown(lifecycle::shutdown(store.clone(), clock))
        .await;
    // Drain HTTP writers first. Also stop clocks if the listener itself failed.
    store.shutdown.send_replace(true);
    let (season_result, sessions) = tokio::join!(season_hub.flush(), store.checkpoint());
    season_result.expect("save arena seasons on shutdown");
    sessions.expect("save arena sessions on shutdown");
    served.expect("serve arena");
}
