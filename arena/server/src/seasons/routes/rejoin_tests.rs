use super::*;
use crate::seasons::schedule::Schedule;
use axum::body::to_bytes;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hmac::{Hmac, Mac};
use std::time::Duration;
use tokio::{sync::watch, time::timeout};

fn signed(id: &str, subject: &str) -> HeaderMap {
    let time = now();
    let mut mac = Hmac::<Sha256>::new_from_slice(&[1; 32]).unwrap();
    mac.update(
        format!("arena-season-join-v1\nPOST\n/api/seasons/{id}/join\n{time}\n{subject}").as_bytes(),
    );
    let mut headers = HeaderMap::new();
    headers.insert("x-arena-account", subject.parse().unwrap());
    headers.insert("x-arena-timestamp", time.to_string().parse().unwrap());
    headers.insert(
        "x-arena-signature",
        B64.encode(mac.finalize().into_bytes()).parse().unwrap(),
    );
    headers
}

#[tokio::test]
async fn existing_seat_is_a_read_even_while_writer_is_busy() {
    let dir = std::env::temp_dir().join(format!("season-rejoin-{}", uuid::Uuid::new_v4()));
    let (stop, shutdown) = watch::channel(false);
    let mut hub = Hub::open(dir.clone(), Schedule::new("test", 2).unwrap(), shutdown)
        .await
        .unwrap();
    hub.identity = Identity::Edge {
        edge: [1; 32],
        seat: [2; 32],
    };
    let table = hub.list().await.pop().unwrap();
    let id = table.game.read().await.world.season.id.clone();
    let enter = |subject| join(State(hub.clone()), Path(id.clone()), signed(&id, subject));
    let first = enter("existing").await.unwrap().into_response();
    let body = to_bytes(first.into_body(), 4096).await.unwrap();

    let writer = table.writer.lock().await;
    // A new account has already missed the read path and is queued behind
    // another write when the operator pauses the shard.
    let newcomer = enter("new");
    tokio::pin!(newcomer);
    assert!(
        timeout(Duration::from_millis(50), &mut newcomer)
            .await
            .is_err()
    );
    let marker = hub.disk.root.join("admission.paused");
    std::fs::write(&marker, []).unwrap();
    let read = timeout(Duration::from_secs(1), enter("existing"))
        .await
        .expect("an existing seat waited for the writer")
        .unwrap()
        .into_response();
    assert_eq!(read.status(), StatusCode::OK);
    assert_eq!(read.headers()[header::CACHE_CONTROL], "no-store");
    assert!(to_bytes(read.into_body(), 4096).await.unwrap() == body);
    drop(writer);
    let (status, Json(reason)) = newcomer.await.err().expect("admitted a queued newcomer");
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(reason["admission"], "paused");
    assert_eq!(table.game.read().await.world.tickets.len(), 1);
    std::fs::remove_file(marker).unwrap();
    assert!(enter("new").await.is_ok());
    assert_eq!(table.game.read().await.world.tickets.len(), 2);
    stop.send_replace(true);
    std::fs::remove_dir_all(dir).unwrap();
}
