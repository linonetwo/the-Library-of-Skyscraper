use super::{
    hub::{Hub, now},
    identity::Identity,
    ops::Admission,
    schedule::Phase,
    turn::Change,
    world::{Plan, World},
};
use crate::store::{Error, error};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
    routing::{get, post},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use skyscraper_arena_server::{PublishedScript, SourceProject};

type Reply = Result<Json<Value>, Error>;

#[cfg(test)]
mod rejoin_tests;

pub fn router(hub: Hub) -> Router<crate::store::Store> {
    Router::new()
        .route("/api/seasons", get(list))
        .route("/metrics/seasons", get(metrics))
        .route("/api/seasons/{id}/join", post(join))
        .route("/api/seasons/{id}/state", get(state))
        .route("/api/seasons/{id}/plan", post(strategy))
        .route("/api/seasons/{id}/scripts", get(project).post(publish))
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

async fn list(State(hub): State<Hub>) -> Json<Value> {
    let time = now();
    let mut seasons = Vec::new();
    for table in hub.list().await {
        let game = table.game.read().await;
        let admission = table.ops.lock().unwrap().admission(&game.world, time);
        let mut summary = game.world.summary();
        summary["admission"] = json!(admission);
        summary["reason"] = json!(admission.reason());
        summary["locksAt"] = json!(game.world.season.locks_at());
        seasons.push(summary);
    }
    let mut list = json!({"now":time, "nextOpen":hub.schedule.current(time).opens_at+hub.schedule.interval, "seasons":seasons});
    if matches!(hub.identity, Identity::Edge { .. }) {
        list["joinMode"] = json!("edge");
    }
    Json(list)
}

async fn metrics(State(hub): State<Hub>) -> String {
    let time = now();
    let mut body = String::new();
    for table in hub.list().await {
        let game = table.game.read().await;
        table
            .ops
            .lock()
            .unwrap()
            .metrics(&game.world, time, &mut body);
    }
    body
}

async fn state(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    Ok(Json(game.world.state(owner(&game.world, &headers)?)))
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
    let table = hub.table(&id).await?;
    {
        let game = table.game.read().await;
        owner(&game.world, &headers)?;
    }
    let mut compilation = hub.compiler.compile(&project).await?;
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
    let script = Box::new(PublishedScript { project, bundle });
    mutate(
        hub,
        id,
        move |world| Ok(Change::Publish(owner(world, &headers)?.to_owned(), script)),
        World::state,
    )
    .await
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
    let mut game = table.game.write_owned().await;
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
        let admission = table.ops.lock().unwrap().admission(&game.world, time);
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
            hub.disk.save(&game).map_err(save_error)?;
        }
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
