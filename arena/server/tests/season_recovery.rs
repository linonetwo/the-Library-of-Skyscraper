#![cfg(unix)]
mod common;

use common::Server;
use serde_json::{Value, json};

#[test]
fn committed_plan_survives_kill_and_the_same_seat_can_resume() {
    let dir = std::env::temp_dir().join(format!("arena-season-{}", uuid::Uuid::new_v4()));
    let old = dir.join("seasons/short/short-0.json");
    std::fs::create_dir_all(old.parent().unwrap()).unwrap();
    std::fs::write(&old, b"interrupted archive").unwrap();
    let server = Server::start(&dir);
    let (status, list) = server.request("GET", "/api/seasons", "", Value::Null);
    assert_eq!(status, 200);
    let current = &list["seasons"][0];
    assert_eq!(current["admission"], "open");
    let base = format!("/api/seasons/{}", current["id"].as_str().unwrap());
    let (status, seat) = server.request("POST", &format!("{base}/join"), "", Value::Null);
    assert_eq!(status, 200);
    let token = seat["token"].as_str().unwrap();
    let (status, before) = server.request(
        "POST",
        &format!("{base}/plan"),
        token,
        json!({"preset":"expand","target":null}),
    );
    assert_eq!(status, 200);
    server.crash();

    let server = Server::start(&dir);
    let path = format!("{base}/state");
    let (status, recovered) = server.request("GET", &path, token, Value::Null);
    assert_eq!(status, 200);
    assert_eq!(recovered["player"]["id"], seat["playerId"]);
    assert_eq!(recovered["player"]["plan"], before["player"]["plan"]);
    assert!(recovered["season"]["tick"].as_u64() >= before["season"]["tick"].as_u64());
    assert_eq!(server.request("GET", &path, "other", Value::Null).0, 401);
    server.stop();
    assert_eq!(std::fs::read(old).unwrap(), b"interrupted archive");
    std::fs::remove_dir_all(&dir).unwrap();
}
