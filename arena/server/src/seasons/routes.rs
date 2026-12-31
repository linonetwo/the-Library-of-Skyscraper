use super::{
    hub::{Hub, now},
    identity::Identity,
    ops::Admission,
    schedule::Phase,
    timeline::Page,
    turn::Change,
    world::{Plan, World},
};
use crate::store::{Error, error};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
    routing::{get, post},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use skyscraper_arena_server::{PublishedScript, SourceProject};

mod settlement;
mod versions;

type Reply = Result<Json<Value>, Error>;

#[cfg(test)]
mod publication_tests;
#[cfg(test)]
mod rejoin_tests;

pub fn router(hub: Hub) -> Router<crate::store::Store> {
    Router::new()
        .route("/api/seasons", get(list))
        .route("/metrics/seasons", get(metrics))
        .route("/api/seasons/{id}/join", post(join))
        .route("/api/seasons/{id}/state", get(state))
        .route("/api/seasons/{id}/report", get(report))
        .route(
            "/api/seasons/{id}/settlement",
            get(settlement::receipt).post(settlement::receipt),
        )
        .route("/api/seasons/{id}/rooms/{room}/hall", get(hall))
        .route("/api/seasons/{id}/timeline", get(timeline))
        .route("/api/seasons/{id}/plan", post(strategy))
        .route("/api/seasons/{id}/scripts", get(project).post(publish))
        .route("/api/seasons/{id}/scripts/preview", post(preview))
        .route("/api/seasons/{id}/scripts/versions", get(versions::list))
        .route(
            "/api/seasons/{id}/scripts/versions/{hash}",
            get(versions::source),
        )
        .route(
            "/api/seasons/{id}/scripts/rollback",
            post(versions::rollback),
        )
        .with_state(hub)
}

fn ticket(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}
fn owner<'a>(world: &'a World, headers: &HeaderMap) -> Result<&'a str, Error> {
    let token = crate::store::bearer(headers);
    world
        .tickets
        .get(&ticket(token))
        .map(String::as_str)
        .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "请恢复本赛季席位"))
}

// One sample per response, outside table locks. A listing is not a reservation.
async fn admissions_paused(hub: &Hub) -> bool {
    let disk = hub.disk.clone();
    tokio::task::spawn_blocking(move || disk.admissions_paused())
        .await
        .unwrap_or(true)
}

async fn list(State(hub): State<Hub>) -> Json<Value> {
    let paused = admissions_paused(&hub).await;
    let time = now();
    let mut seasons = Vec::new();
    for table in hub.list().await {
        let game = table.game.read().await;
        let admission = table
            .ops
            .lock()
            .unwrap()
            .admission(&game.world, time, paused);
        let mut summary = game.world.summary();
        if paused {
            summary["admissionPaused"] = json!(true);
        }
        summary["admission"] = json!(admission);
        summary["reason"] = json!(admission.reason());
        summary["locksAt"] = json!(game.world.season.locks_at());
        seasons.push(summary);
    }
    let mut list = json!({"now":time, "seasons":seasons});
    // The gateway ignores absent opening times but rejects non-numeric values.
    if !paused {
        list["nextOpen"] = json!(hub.schedule.current(time).opens_at + hub.schedule.interval);
    }
    if matches!(hub.identity, Identity::Edge { .. }) {
        list["joinMode"] = json!("edge");
    }
    Json(list)
}

async fn metrics(State(hub): State<Hub>) -> String {
    let paused = admissions_paused(&hub).await;
    let time = now();
    let (stalls, handoffs) = hub.workers.transport_counts();
    let mut body = format!(
        "arena_season_worker_timeouts_total {stalls}\narena_season_worker_handoffs_total {handoffs}\n"
    );
    for table in hub.list().await {
        let game = table.game.read().await;
        table
            .ops
            .lock()
            .unwrap()
            .metrics(&game.world, time, paused, &mut body);
    }
    body
}

async fn hall(
    State(hub): State<Hub>,
    Path((id, room)): Path<(String, String)>,
    headers: HeaderMap,
) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    let player = owner(&game.world, &headers)?;
    let missing = || error(StatusCode::NOT_FOUND, "当前视野中没有这间书厅");
    let room = room.try_into().map_err(|_| missing())?;
    if !game.world.visible(player).contains(&room) {
        return Err(missing());
    }
    Ok(Json(game.world.hall(room, player)))
}

async fn state(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    Ok(Json(game.world.state(owner(&game.world, &headers)?)))
}

async fn report(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    if let Some(table) = hub.live(&id).await {
        let game = table.game.read().await;
        return Ok(Json(game.world.report_for(owner(&game.world, &headers)?)));
    }
    let missing = || error(StatusCode::NOT_FOUND, "战报尚未归档");
    let opens = hub.schedule.opened(&id).ok_or_else(missing)?;
    let archive_id = hub.schedule.current(opens).id;
    if id != archive_id {
        return Err(missing());
    }
    let seat = ticket(crate::store::bearer(&headers));
    tokio::task::spawn_blocking(move || {
        let results = hub.disk.results(&archive_id).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                missing()
            } else {
                save_error(e)
            }
        })?;
        results
            .personal(&seat)
            .map(Json)
            .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "请恢复本赛季席位"))
    })
    .await
    .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "战报读取中断"))?
}

async fn timeline(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Query(page): Query<Page>,
) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    Ok(Json(
        game.world.timeline(owner(&game.world, &headers)?, page),
    ))
}

async fn project(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    let team = &game.world.teams[owner(&game.world, &headers)?];
    Ok(Json(json!(
        team.program.as_ref().map(|p| &p.script.project)
    )))
}

async fn join(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Error> {
    let token = hub.identity.issue(&id, &headers, now())?;
    let digest = ticket(&token);
    let cache = [(header::CACHE_CONTROL, "no-store")];
    let credentials = move |world: &World, player: &str| json!({"playerId":player,"seasonId":world.season.id,"token":token});
    // A verified rejoin needs neither a turn nor a checkpoint. In particular,
    // don't hold the turn writer while waiting for a slow background save.
    if matches!(hub.identity, Identity::Edge { .. }) {
        let table = hub.table(&id).await?;
        let game = table.game.read().await;
        if let Some(player) = game.world.tickets.get(&digest) {
            return Ok((cache, Json(credentials(&game.world, player))));
        }
    }
    let reply = mutate(hub, id, move |_| Ok(Change::Join(digest)), credentials).await?;
    Ok((cache, reply))
}

async fn strategy(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(plan): Json<Plan>,
) -> Reply {
    mutate(
        hub,
        id,
        move |world| {
            let player = owner(world, &headers)?;
            if plan
                .target
                .is_some_and(|p| !world.visible(player).contains(&p))
            {
                return Err(error(StatusCode::BAD_REQUEST, "请从当前可见房间中选择目标"));
            }
            Ok(Change::Strategy(player.to_owned(), plan))
        },
        World::state,
    )
    .await
}

async fn publish(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(project): Json<SourceProject>,
) -> Reply {
    let compiler = hub.compiler.clone();
    publish_with(hub, id, headers, project, async |source| {
        compiler.compile(source).await
    })
    .await
}

async fn publish_with(
    hub: Hub,
    id: String,
    headers: HeaderMap,
    project: SourceProject,
    compile: impl AsyncFnOnce(&SourceProject) -> Result<Value, Error>,
) -> Reply {
    let table = hub.table(&id).await?;
    // Order by authenticated submission, not compiler completion. No game
    // lock is held while waiting for the compiler (including cache hits).
    let revision = {
        let game = table.game.read().await;
        let player = owner(&game.world, &headers)?;
        game.world.teams[player].next_publication()
    };
    let compilation = compile(&project).await?;
    let script = Box::new(program(project, compilation)?);
    mutate(
        hub,
        id,
        move |world| {
            let player = owner(world, &headers)?;
            if !world.teams[player].is_current(revision) {
                return Err(error(StatusCode::CONFLICT, "已有更新的计划或脚本请求"));
            }
            Ok(Change::Publish(player.to_owned(), script))
        },
        World::state,
    )
    .await
}

async fn preview(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(project): Json<SourceProject>,
) -> Reply {
    let table = hub.table(&id).await?;
    let preview = {
        let game = table.game.read().await;
        super::rules::preview::Preview::capture(&game.world, owner(&game.world, &headers)?)
    };
    let compilation = hub.compiler.compile(&project).await?;
    let candidate = program(project, compilation)?;
    Ok(Json(preview.compare(candidate, &hub.previews).await))
}

fn program(project: SourceProject, mut compilation: Value) -> Result<PublishedScript, Error> {
    let Some(bundle) = compilation.as_object_mut().unwrap().remove("bundle") else {
        let message = compilation["diagnostics"][0]["message"]
            .as_str()
            .unwrap_or("请检查规则源码");
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "error":message, "diagnostics":compilation["diagnostics"]
            })),
        ));
    };
    Ok(PublishedScript { project, bundle })
}

async fn mutate(
    hub: Hub,
    id: String,
    change: impl FnOnce(&World) -> Result<Change, Error> + Send + 'static,
    reply: impl FnOnce(&World, &str) -> Value + Send + 'static,
) -> Reply {
    let table = hub.table(&id).await?;
    let writer = table.writer.clone().lock_owned().await;
    let time = now();
    hub.before_edit(&table, time).await.map_err(save_error)?;
    let mut durable = table.checkpoint.clone().lock_owned().await;
    let mut game = table.game.clone().write_owned().await;
    tokio::task::spawn_blocking(move || {
        let _writer = writer;
        let update = change(&game.world)?;
        // Two first joins can both miss the read path. Recheck under the
        // writer before admission so only one of them consumes a seat.
        if let Change::Join(ticket) = &update
            && let Some(player) = game.world.tickets.get(ticket)
        {
            return Ok(Json(reply(&game.world, player)));
        }
        if time >= game.world.season.ends_at || game.world.phase() == Phase::Settled {
            return Err(error(StatusCode::CONFLICT, "本场已结算"));
        }
        // Re-read under the writer, after ticket deduplication. Never gate
        // edits, replays or existing seats on an operator's admission switch.
        let paused = matches!(update, Change::Join(_)) && hub.disk.admissions_paused();
        let admission = table
            .ops
            .lock()
            .unwrap()
            .admission(&game.world, time, paused);
        if admission == Admission::Recovering {
            return Err(error(
                StatusCode::SERVICE_UNAVAILABLE,
                "正在同步权威进度，请稍后重试",
            ));
        }
        if matches!(update, Change::Join(_))
            && let Some(reason) = admission.reason()
        {
            return Err((
                StatusCode::CONFLICT,
                Json(json!({"error":reason,"admission":admission})),
            ));
        }
        if game.world.teams.is_empty() {
            game.world.tick = game.world.season.tick_at(time);
        }
        table
            .save_before_edit(&hub.disk, &game, &mut durable)
            .map_err(save_error)?;
        let player = hub.disk.edit(&mut game, update).map_err(|e| {
            table
                .ops
                .lock()
                .unwrap()
                .saved(std::time::Duration::ZERO, false);
            save_error(e)
        })?;
        Ok(Json(reply(&game.world, &player)))
    })
    .await
    .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "赛季写入中断"))?
}

fn save_error(err: std::io::Error) -> Error {
    eprintln!("season save: {err}");
    error(StatusCode::SERVICE_UNAVAILABLE, "赛季存档暂时繁忙")
}
