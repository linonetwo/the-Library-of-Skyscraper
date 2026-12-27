#![cfg(unix)]
#[allow(dead_code)]
mod common;

use common::Server;
use serde_json::{Value, json};

#[test]
fn shelf_training_from_spawn_through_restart() {
    let dir = std::env::temp_dir().join(format!("arena-shelf-{}", uuid::Uuid::new_v4()));
    let server = Server::start(&dir);
    let (status, credentials) =
        server.request("POST", "/api/sessions", "", json!({"mode":"training"}));
    assert_eq!(status, 200);
    let token = credentials["token"].as_str().unwrap();
    let base = format!(
        "/api/sessions/{}",
        credentials["sessionId"].as_str().unwrap()
    );
    let path = format!("{base}/shelf");
    let view = |server: &Server| {
        let (status, body) = server.request("GET", &path, token, Value::Null);
        assert_eq!(status, 200, "{body}");
        body
    };
    let command = |cmd: Value| {
        let (status, body) =
            server.request("POST", &format!("{base}/commands"), token, cmd.clone());
        assert_eq!(status, 200, "{cmd}: {body}");
        assert!(!body.to_string().contains("water-1"));
        body
    };
    command(json!({"type":"pause","paused":true}));
    assert_ne!(server.request("GET", &path, "wrong", Value::Null).0, 200);
    let initial = view(&server);
    assert_eq!(initial["candidate"], Value::Null);
    let actor = "p1-gatherer";
    command(json!({"type":"move","actorId":actor,"roomId":"room-1"}));
    command(json!({"type":"step","ticks":20}));
    let loaded = command(json!({"type":"gather","actorId":actor}));
    let cargo = |state: &Value| {
        state["actors"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == actor)
            .unwrap()["cargo"]
            .as_u64()
            .unwrap()
    };
    let step = || command(json!({"type":"step","ticks":1}));
    step();
    let interact =
        |kind| command(json!({"type":kind,"actorId":actor,"shelfId":initial["shelfId"]}));
    interact("scanShelf");
    let scanned = view(&server);
    assert_eq!(scanned["candidate"]["key"], "7·水 / β");
    assert!(scanned["remainingTicks"].is_null());
    step();
    let spent = interact("identifyShelf");
    assert_eq!(cargo(&loaded) - cargo(&spent), 3);
    step();
    interact("scanShelf");
    let known = view(&server);
    assert_eq!(known["receipt"]["cargoAfter"], cargo(&spent));
    assert_eq!(
        known["remainingTicks"],
        120 - known["tick"].as_u64().unwrap()
    );
    server.stop();
    let server = Server::start(&dir);
    assert_eq!(view(&server), known);
    server.stop();
    std::fs::remove_dir_all(dir).unwrap();
}
