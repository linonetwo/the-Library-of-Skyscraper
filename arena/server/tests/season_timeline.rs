#![cfg(unix)]
mod common;

use common::Server;
use serde_json::Value;
use std::{
    fs, thread,
    time::{Duration, Instant},
};

#[test]
fn timeline_is_bound_to_the_seat_even_across_restart() {
    let dir = std::env::temp_dir().join(format!("arena-timeline-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let server = Server::start(&dir);
    let (_, list) = server.request("GET", "/api/seasons", "", Value::Null);
    let id = list["seasons"][0]["id"].as_str().unwrap();
    let join = format!("/api/seasons/{id}/join");
    let timeline = format!("/api/seasons/{id}/timeline?limit=1");
    let (_, first) = server.request("POST", &join, "", Value::Null);
    let (_, second) = server.request("POST", &join, "", Value::Null);
    assert_ne!(first["playerId"], second["playerId"]);
    assert_eq!(
        server.request("GET", &timeline, "invalid", Value::Null).0,
        401
    );
    server.crash();
    let server = Server::start(&dir);
    let deadline = Instant::now() + Duration::from_secs(12);
    for seat in [first, second] {
        let token = seat["token"].as_str().unwrap();
        let owner = seat["playerId"].as_str().unwrap();
        loop {
            let (status, page) = server.request("GET", &timeline, token, Value::Null);
            assert_eq!(status, 200);
            assert_eq!(page["playerId"], owner);
            let frames = page["frames"].as_array().unwrap();
            if let Some(frame) = frames.first() {
                assert_eq!(frames.len(), 1);
                let actors = frame["actors"].as_array().unwrap();
                assert_eq!(actors.len(), 3);
                for actor in actors {
                    assert!(
                        actor["actorId"]
                            .as_str()
                            .unwrap()
                            .starts_with(&format!("{owner}-"))
                    );
                }
                break;
            }
            assert!(Instant::now() < deadline, "no completed season turn");
            thread::sleep(Duration::from_millis(100));
        }
    }
    server.stop();
    fs::remove_dir_all(dir).unwrap();
}
