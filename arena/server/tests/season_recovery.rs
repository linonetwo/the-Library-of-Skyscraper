#![cfg(unix)]
mod common;

use common::Server;
use serde_json::{Value, json};

#[cfg(target_os = "linux")]
#[test]
fn sigterm_waits_for_slow_checkpoint_and_persists_coalesced_turns() {
    use std::{
        fs,
        process::Command,
        thread,
        time::{Duration, Instant},
    };

    let dir = std::env::temp_dir().join(format!("season-stop-{}", uuid::Uuid::new_v4()));
    let server = Server::start(&dir);
    let (_, list) = server.request("GET", "/api/seasons", "", Value::Null);
    let id = list["seasons"][0]["id"].as_str().unwrap();
    let base = format!("/api/seasons/{id}");
    let (status, seat) = server.request("POST", &format!("{base}/join"), "", Value::Null);
    assert_eq!(status, 200);
    let token = seat["token"].as_str().unwrap();
    let state = || {
        server
            .request("GET", &format!("{base}/state"), token, Value::Null)
            .1
    };
    let root = dir.join("seasons").join(id.split_once('-').unwrap().0);
    let pending = root.join(format!("{id}.pending"));
    // A FIFO blocks the background File::create without delaying the HTTP reader.
    assert!(
        Command::new("mkfifo")
            .arg(&pending)
            .status()
            .unwrap()
            .success()
    );
    let first = state()["season"]["tick"].as_u64().unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    let seen = loop {
        let tick = state()["season"]["tick"].as_u64().unwrap();
        if tick >= first + 2 {
            break tick;
        }
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(100));
    };
    let stopping = thread::spawn(move || server.stop());
    thread::sleep(Duration::from_millis(300));
    assert!(!stopping.is_finished());
    // Free the real pending path before unblocking the old write. fsync on
    // the FIFO fails; the shutdown barrier must still write a regular file.
    let fifo = root.join("blocked-write");
    fs::rename(pending, &fifo).unwrap();
    let _reader = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(fifo)
        .unwrap();
    stopping.join().unwrap();
    let saved: Value =
        serde_json::from_slice(&fs::read(root.join(format!("{id}.json"))).unwrap()).unwrap();
    let persisted = saved["world"]["tick"].as_u64().unwrap();
    eprintln!("shutdown: first={first}, observed={seen}, persisted={persisted}");
    assert!(persisted >= seen);
    let restarted = Server::start(&dir);
    let (status, restored) = restarted.request("GET", &format!("{base}/state"), token, Value::Null);
    assert_eq!(status, 200);
    assert_eq!(restored["player"]["id"], seat["playerId"]);
    assert!(restored["season"]["tick"].as_u64().unwrap() >= persisted);
    restarted.stop();
    fs::remove_dir_all(dir).unwrap();
}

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
