#![cfg(unix)]
mod common;
#[path = "season_identity/settlement.rs"]
mod settlement;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use common::Server;
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::Sha256;
use std::{
    fs,
    path::Path,
    sync::Barrier,
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

const ACCOUNT: &str = "test-issuer:private-subject-17";

fn edge(dir: &Path, signing: u8) -> Server {
    shard_edge(dir, signing, "0", 2)
}

fn shard_edge(dir: &Path, signing: u8, shard: &str, seat: u8) -> Server {
    Server::with_env(
        dir,
        &[
            ("ARENA_SEASON_PROFILE", "test"),
            ("ARENA_SEASON_SHARD", shard),
            ("ARENA_SEASON_CAPACITY", "2"),
            ("ARENA_SEASON_EDGE_KEY", &B64.encode([signing; 32])),
            ("ARENA_SEASON_SEAT_KEY", &B64.encode([seat; 32])),
        ],
    )
}

#[test]
fn seat_fingerprints_follow_the_shard_checkpoint_directory() {
    let dir = std::env::temp_dir().join(format!("arena-shard-edge-{}", uuid::Uuid::new_v4()));
    let default = edge(&dir, 1);
    let (status, other) = signed_join(&default, &current(&default), 1, ACCOUNT);
    assert_eq!(status, 200);
    default.stop();

    let server = shard_edge(&dir, 1, "7", 3);
    let season = current(&server);
    assert!(season.starts_with("test-7-"));
    let (status, seat) = signed_join(&server, &season, 1, ACCOUNT);
    assert_eq!(status, 200);
    assert!(seat["token"] != other["token"]);
    server.crash();

    let server = shard_edge(&dir, 4, "7", 3);
    let (status, recovered) = signed_join(&server, &season, 4, ACCOUNT);
    assert_eq!(status, 200);
    assert!(recovered == seat);
    server.stop();
    for namespace in ["test", "test-7"] {
        assert!(
            dir.join("seasons")
                .join(namespace)
                .join("seat-key.sha256")
                .is_file()
        );
    }
    fs::remove_dir_all(dir).unwrap();
}

fn current(server: &Server) -> String {
    let (_, list) = server.request("GET", "/api/seasons", "", Value::Null);
    list["seasons"][0]["id"].as_str().unwrap().to_owned()
}

fn signed_join(server: &Server, season: &str, signing: u8, account: &str) -> (u16, Value) {
    signed(
        server,
        signing,
        account,
        "POST",
        &format!("/api/seasons/{season}/join"),
        Value::Null,
    )
}

fn signed(
    server: &Server,
    signing: u8,
    account: &str,
    method: &str,
    path: &str,
    body: Value,
) -> (u16, Value) {
    signed_with_match(server, signing, account, method, path, body, None)
}

fn signed_with_match(
    server: &Server,
    signing: u8,
    account: &str,
    method: &str,
    path: &str,
    body: Value,
    expected: Option<&str>,
) -> (u16, Value) {
    let operation = path.rsplit('/').next().unwrap();
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .to_string();
    let mut mac = Hmac::<Sha256>::new_from_slice(&[signing; 32]).unwrap();
    mac.update(
        format!("arena-season-{operation}-v1\n{method}\n{path}\n{timestamp}\n{account}").as_bytes(),
    );
    let signature = B64.encode(mac.finalize().into_bytes());
    let mut headers = vec![
        ("X-Arena-Account", account),
        ("X-Arena-Timestamp", &timestamp),
        ("X-Arena-Signature", &signature),
    ];
    if let Some(tag) = expected {
        headers.push(("If-Match", tag));
    }
    server.request_with_headers(method, path, "", body, &headers)
}

#[test]
fn anonymous_short_season_still_assigns_independent_seats() {
    let dir = std::env::temp_dir().join(format!("arena-anon-{}", uuid::Uuid::new_v4()));
    let server = Server::start(&dir);
    assert!(
        server
            .request("GET", "/api/seasons", "", Value::Null)
            .1
            .get("joinMode")
            .is_none()
    );
    let path = format!("/api/seasons/{}/join", current(&server));
    let join = || server.request("POST", &path, "", json!({"account":ACCOUNT}));
    let (a, first) = join();
    let (b, second) = join();
    assert_eq!((a, b), (200, 200));
    assert_ne!(first["playerId"], second["playerId"]);
    assert_ne!(first["token"], second["token"]);
    server.stop();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn pause_is_local_to_one_namespace_and_survives_an_edge_restart() {
    let dir = std::env::temp_dir().join(format!("arena-pause-{}", uuid::Uuid::new_v4()));
    let start = || shard_edge(&dir, 1, "7", 3);
    let server = start();
    let season = current(&server);
    let original = signed_join(&server, &season, 1, ACCOUNT);
    assert_eq!(original.0, 200);
    let marker = dir.join("seasons/test-7/admission.paused");
    fs::write(&marker, []).unwrap();
    let check = |server: &Server| {
        let (status, list) = server.request("GET", "/api/seasons", "", Value::Null);
        assert_eq!(status, 200);
        assert_eq!(list["joinMode"], "edge");
        assert!(list.get("nextOpen").is_none());
        for row in list["seasons"].as_array().unwrap() {
            assert_eq!(row["admissionPaused"], true);
            assert_eq!(row["admission"], "paused");
        }
        assert!(signed_join(server, &season, 1, ACCOUNT) == original);
        assert_eq!(signed_join(server, &season, 2, ACCOUNT).0, 401);
        let (code, rejected) = signed_join(server, &season, 1, "new");
        assert_eq!(code, 409);
        assert_eq!(rejected["admission"], "paused");
        assert_eq!(rejected["error"], list["seasons"][0]["reason"]);
    };
    check(&server);
    server.stop();
    let peer = edge(&dir, 1);
    assert_eq!(signed_join(&peer, &current(&peer), 1, ACCOUNT).0, 200);
    peer.stop();
    let server = start();
    check(&server);
    fs::remove_file(marker).unwrap();
    let list = server.request("GET", "/api/seasons", "", Value::Null).1;
    assert!(list["nextOpen"].is_number());
    assert_eq!(list["seasons"][0]["admission"], "open");
    assert_eq!(signed_join(&server, &season, 1, "new").1["playerId"], "p2");
    server.stop();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn anonymous_pause_preserves_the_bearer_but_never_reuses_join() {
    let dir = std::env::temp_dir().join(format!("arena-anon-pause-{}", uuid::Uuid::new_v4()));
    let server = Server::with_env(&dir, &[("ARENA_SEASON_PROFILE", "test")]);
    let root = format!("/api/seasons/{}", current(&server));
    let join = |token| server.request("POST", &format!("{root}/join"), token, Value::Null);
    let first = join("").1;
    let token = first["token"].as_str().unwrap();
    let marker = dir.join("seasons/test/admission.paused");
    fs::write(&marker, []).unwrap();
    assert_eq!(join("").0, 409);
    assert_eq!(join(token).1["admission"], "paused");
    let plan = json!({"preset":"defend"});
    assert_eq!(
        server
            .request("POST", &format!("{root}/plan"), token, plan)
            .0,
        200
    );
    let (status, state) = server.request("GET", &format!("{root}/state"), token, Value::Null);
    assert_eq!(status, 200);
    assert_eq!(state["season"]["players"], 1);
    assert_eq!(state["player"]["plan"]["preset"], "defend");
    fs::remove_file(marker).unwrap();
    assert_eq!(join("").1["playerId"], "p2");
    server.stop();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn locked_and_retained_results_allow_recovery_not_new_admission() {
    let dir = std::env::temp_dir().join(format!("arena-lock-{}", uuid::Uuid::new_v4()));
    let server = edge(&dir, 1);
    assert_eq!(
        server.request("GET", "/api/seasons", "", Value::Null).1["joinMode"],
        "edge"
    );
    let season = current(&server);
    let original = signed_join(&server, &season, 1, ACCOUNT);
    assert_eq!(original.0, 200);
    server.stop();

    // Advance only this fixture's clock, preserving the actual Join log and ticket.
    let file = dir.join(format!("seasons/test/{season}.json"));
    for tick in [470u64, 600] {
        let opened = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs()
            - tick;
        let mut game: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        game["world"]["season"]["opensAt"] = json!(opened);
        game["world"]["season"]["endsAt"] = json!(opened + 600);
        game["world"]["tick"] = json!(tick);
        fs::write(&file, serde_json::to_vec(&game).unwrap()).unwrap();
        let server = edge(&dir, 1);
        assert_eq!(signed_join(&server, &season, 1, ACCOUNT), original);
        let refused = signed_join(&server, &season, 1, "newcomer");
        assert_eq!(refused.0, 409);
        if tick == 470 {
            assert_eq!(refused.1["admission"], "locked");
        }
        server.stop();
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn repeated_edge_join_is_atomic_private_and_recovers_through_crash_and_key_rotation() {
    let dir = std::env::temp_dir().join(format!("arena-edge-{}", uuid::Uuid::new_v4()));
    let server = edge(&dir, 1);
    let season = current(&server);
    let path = format!("/api/seasons/{season}/join");
    let state = format!("/api/seasons/{season}/state");
    assert_eq!(
        server
            .request(
                "POST",
                &path,
                "",
                json!({"account":ACCOUNT,"playerId":"p1"})
            )
            .0,
        401
    );
    assert_eq!(
        server
            .request_with_headers(
                "POST",
                &path,
                "",
                Value::Null,
                &[("X-Arena-Account", ACCOUNT)]
            )
            .0,
        401
    );
    assert_eq!(signed_join(&server, &season, 3, ACCOUNT).0, 401);

    let start = Barrier::new(12);
    let replies = thread::scope(|s| {
        let jobs: Vec<_> = (0..12)
            .map(|_| {
                s.spawn(|| {
                    start.wait();
                    signed_join(&server, &season, 1, ACCOUNT)
                })
            })
            .collect();
        jobs.into_iter()
            .map(|job| job.join().unwrap())
            .collect::<Vec<_>>()
    });
    let (status, first) = &replies[0];
    assert_eq!(*status, 200);
    assert!(replies.iter().all(|r| r == &replies[0]));
    assert_eq!(first["playerId"], "p1");
    assert!(!first.to_string().contains(ACCOUNT));
    let token = first["token"].as_str().unwrap();
    let (_, before) = server.request("GET", &state, token, Value::Null);
    assert_eq!(before["season"]["players"], 1);
    assert_eq!(before["actors"].as_array().unwrap().len(), 3);
    assert!(!before.to_string().contains(ACCOUNT));
    assert_eq!(server.request("GET", &state, ACCOUNT, Value::Null).0, 401);

    let (status, second) = signed_join(&server, &season, 1, "other");
    assert_eq!(status, 200);
    assert_ne!(second["token"], first["token"]);
    assert_eq!(second["playerId"], "p2");
    assert_eq!(
        signed_join(&server, &season, 1, "third").1["admission"],
        "full"
    );
    server.crash();
    let server = edge(&dir, 3);
    assert_eq!(signed_join(&server, &season, 1, ACCOUNT).0, 401);
    assert_eq!(signed_join(&server, &season, 3, ACCOUNT), replies[0]);
    let (_, after) = server.request("GET", &state, token, Value::Null);
    assert_eq!(after["player"]["id"], "p1");
    assert_eq!(after["season"]["players"], 2);
    server.stop();
    for file in fs::read_dir(dir.join("seasons/test")).unwrap() {
        let saved = fs::read_to_string(file.unwrap().path()).unwrap();
        for secret in [ACCOUNT, token, &B64.encode([2; 32])] {
            assert!(!saved.contains(secret));
        }
    }
    fs::remove_dir_all(dir).unwrap();
}
