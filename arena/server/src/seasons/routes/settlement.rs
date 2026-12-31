//! An acknowledgement of a sealed result, not a transfer of currency or items.
use super::{Hub, error, now, ticket};
use crate::{seasons::schedule::Season, store::Error};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, ErrorKind, Write},
    path::Path as Directory,
};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Evidence {
    settlement_version: u32,
    season_id: String,
    player_id: String,
    through_tick: u64,
    rank: u64,
    score: u64,
    breakdown: Points,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Points {
    deliveries: u64,
    control: u64,
    combat: u64,
    // Old scorecards and upgraded zero-bonus scorecards mean the same thing.
    #[serde(default)]
    objective: u64,
}

impl Evidence {
    fn from_card(season: Season, card: Value) -> Option<Self> {
        let summary = &card["season"];
        let through_tick = season.tick_at(season.ends_at);
        let player = card["playerId"].as_str()?;
        let rank = card["rank"].as_u64()?;
        let score = card["score"].as_u64()?;
        let rows = card["standings"].as_array()?;
        let mut own = rows.iter().filter(|row| row["id"] == player);
        let row = own.next()?;
        let points: Points = serde_json::from_value(card["breakdown"].clone()).ok()?;
        let total = points
            .deliveries
            .checked_add(points.combat)?
            .checked_add(points.control)?
            .checked_add(points.objective)?;
        let mut higher = 0;
        for standing in rows {
            higher += u64::from(standing["score"].as_u64()? > score);
        }
        if summary["opensAt"] != season.opens_at
            || summary["endsAt"] != season.ends_at
            || summary["tick"] != through_tick
            || summary["tickSeconds"] != season.tick_seconds
            || own.next().is_some()
            || player.is_empty()
            || player.starts_with("bot-")
            || row["bot"] == true
            || row["rank"] != rank
            || row["score"] != score
            || total != score
            || card["report"]["delivered"] != points.deliveries
            || card["report"]["controlScore"] != points.control
            || rank != 1 + higher
        {
            return None;
        }
        Some(Self {
            settlement_version: 1,
            season_id: season.id,
            player_id: player.into(),
            through_tick,
            rank,
            score,
            breakdown: points,
        })
    }
}

fn digest(value: &impl Serialize) -> io::Result<String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Claim {
    receipt_id: String,
    evidence_id: String,
    claimed_at: u64,
    evidence: Evidence,
}

// Publish only a complete, synced record. Concurrent winners cannot overwrite
// each other, and a crash before linking leaves only an ignored staging file.
fn publish(dir: &Directory, claim: &Claim) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let pending = dir.join(format!("{}.pending", uuid::Uuid::new_v4()));
    let mut file = File::create_new(&pending)?;
    let result = (|| {
        file.write_all(&serde_json::to_vec(claim)?)?;
        file.sync_all()?;
        match fs::hard_link(&pending, dir.join(&claim.receipt_id)) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => Ok(()),
            other => other,
        }
    })();
    drop(file);
    let _ = fs::remove_file(pending);
    result
}

fn record(
    root: &Directory,
    seat: &str,
    current: Evidence,
    claim: bool,
    expected: Option<&header::HeaderValue>,
) -> io::Result<Option<Value>> {
    // Stable across changes to content, rank, scoring and settlement version.
    let id = digest(&("arena-season-receipt", &current.season_id, seat))?;
    let dir = root.join(format!("{}.receipts", current.season_id));
    let path = dir.join(&id);
    let evidence_id = digest(&current)?;
    // Compare inside the same operation that publishes this exact evidence.
    if claim && expected.is_some_and(|tag| tag != format!("\"{id}.{evidence_id}\"").as_str()) {
        return Ok(None);
    }
    let bytes = match fs::read(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => {
            if !claim {
                let mut view = json!(current);
                view["state"] = json!("pending");
                view["receiptId"] = json!(id);
                view["evidenceId"] = json!(evidence_id);
                view["claimedAt"] = Value::Null;
                return Ok(Some(view));
            }
            publish(
                &dir,
                &Claim {
                    receipt_id: id.clone(),
                    evidence_id: evidence_id.clone(),
                    claimed_at: now(),
                    evidence: current,
                },
            )?;
            fs::read(&path)?
        }
        result => result?,
    };
    let saved: Claim = serde_json::from_slice(&bytes)?;
    if saved.receipt_id != id || digest(&saved.evidence)? != saved.evidence_id {
        return Err(io::Error::other("inconsistent settlement receipt"));
    }
    #[cfg(unix)]
    if claim {
        File::open(&dir)?.sync_all()?;
        File::open(root)?.sync_all()?;
    }
    let mut view = json!(saved.evidence);
    view["receiptId"] = json!(id);
    view["claimedAt"] = json!(saved.claimed_at);
    view["evidenceId"] = json!(saved.evidence_id);
    view["state"] = json!("claimed");
    if evidence_id != saved.evidence_id {
        view["state"] = json!("blocked");
        view["currentEvidenceId"] = json!(evidence_id);
    }
    Ok(Some(view))
}

pub(super) async fn receipt(
    State(hub): State<Hub>,
    Path(id): Path<String>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Error> {
    let claim = match method {
        Method::GET => false,
        Method::POST => true,
        _ => return Err(error(StatusCode::METHOD_NOT_ALLOWED, "仅支持 GET 和 POST")),
    };
    let time = now();
    let seat = ticket(&hub.identity.settlement_seat(&id, &headers, time, claim)?);
    if !body.is_empty() && body != "null" {
        return Err(error(StatusCode::BAD_REQUEST, "结算不接受自报参数"));
    }
    let missing = || error(StatusCode::NOT_FOUND, "没有本账号的结算凭据");
    let opens = hub
        .schedule
        .opened(&id)
        .filter(|&t| t <= time)
        .ok_or_else(missing)?;
    let season = hub.schedule.current(opens);
    if season.id != id {
        return Err(missing());
    }
    let unsealed = || error(StatusCode::CONFLICT, "终局尚未封存");
    if time < season.ends_at {
        return Err(unsealed());
    }
    let unavailable = || {
        error(
            StatusCode::SERVICE_UNAVAILABLE,
            "结算证据或领取记录暂不可用",
        )
    };
    let view = tokio::task::spawn_blocking(move || {
        let results = hub.disk.results(&id).map_err(|e| match e.kind() {
            ErrorKind::NotFound => unsealed(),
            _ => unavailable(),
        })?;
        let card = results.personal(&seat).ok_or_else(missing)?;
        let current = Evidence::from_card(season, card).ok_or_else(unavailable)?;
        record(
            &hub.disk.root,
            &seat,
            current,
            claim,
            headers.get(header::IF_MATCH),
        )
        .map_err(|_| unavailable())?
        .ok_or_else(|| {
            error(
                StatusCode::PRECONDITION_FAILED,
                "账户或成绩已变化，请重新查询",
            )
        })
    })
    .await
    .map_err(|_| unavailable())??;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(view)))
}

#[cfg(test)]
#[test]
fn receipt_is_scoped_to_one_account_and_one_sealed_season() {
    use crate::seasons::{
        disk::{Disk, Game},
        schedule::Schedule,
        world::World,
    };
    let root = std::env::temp_dir().join(format!("claims-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(root.clone()).unwrap();
    let mut ids = std::collections::BTreeSet::new();
    for opens in [0, 120] {
        let season = Schedule::new("test", 3).unwrap().current(opens);
        let mut world = World::new(season.clone(), opens);
        world.join("first".into());
        world.join("second".into());
        world.spawn_team("bot-1".into());
        for _ in 0..600 {
            world.advance(Default::default());
        }
        disk.save(&Game::from_world(world)).unwrap();
        for seat in ["first", "second"] {
            let card = disk.results(&season.id).unwrap().personal(seat).unwrap();
            let evidence = Evidence::from_card(season.clone(), card.clone()).unwrap();
            let claimed = record(&root, seat, evidence, true, None).unwrap().unwrap();
            assert_eq!(claimed["rank"], card["rank"]);
            assert_eq!(claimed["score"], card["score"]);
            assert!(ids.insert(claimed["receiptId"].as_str().unwrap().to_owned()));
            let mut wrong = card;
            wrong["score"] = json!(u32::MAX);
            assert!(Evidence::from_card(season.clone(), wrong).is_none());
        }
    }
    drop(disk);
    fs::remove_dir_all(root).unwrap();
}
