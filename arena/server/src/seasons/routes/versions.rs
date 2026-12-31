use super::*;
use crate::{script_version_routes::Rollback, seasons::disk::Disk};
use skyscraper_arena_server::ScriptVersionMetadata;

#[cfg(test)]
mod tests;

pub async fn list(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    let table = hub.table(&id).await?;
    let game = table.game.read().await;
    let team = &game.world.teams[owner(&game.world, &headers)?];
    Ok(Json(json!(team.script_versions())))
}

fn lookup(
    world: &World,
    player: &str,
    hash: &str,
    disk: &Disk,
) -> Result<(ScriptVersionMetadata, PublishedScript), Error> {
    let team = &world.teams[player];
    let index = team.script_versions();
    let version = index
        .versions
        .into_iter()
        .find(|v| v.source_hash == hash)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "本队没有这个规则版本"))?;
    let script = if index.active_source_hash.as_deref() == Some(hash) {
        team.program.as_ref().unwrap().script.clone()
    } else {
        disk.archived(&world.season.id, &version.source_hash)
            .map_err(save_error)?
    };
    Ok((version, script))
}

pub async fn source(
    State(hub): State<Hub>,
    Path((id, hash)): Path<(String, String)>,
    headers: HeaderMap,
) -> Reply {
    let game = hub.table(&id).await?.game.read_owned().await;
    tokio::task::spawn_blocking(move || {
        let player = owner(&game.world, &headers)?;
        let (version, script) = lookup(&game.world, player, &hash, &hub.disk)?;
        Ok(Json(json!({"version":version,"project":script.project})))
    })
    .await
    .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "版本读取中断"))?
}

pub async fn rollback(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(input): Json<Rollback>,
) -> Reply {
    let disk = hub.disk.clone();
    mutate(
        hub,
        id,
        move |world| {
            let player = owner(world, &headers)?;
            let (_, script) = lookup(world, player, &input.source_hash, &disk)?;
            Ok(Change::Publish(player.into(), Box::new(script)))
        },
        World::state,
    )
    .await
}
