use super::*;
use crate::tower_session_create::{PreparedMap, TowerPack};
use serde_json::{Value, json};
use skyscraper_arena_server::tower::{
    asset::{Point, Slot, SpawnSeat, TowerMap},
    binding::MapIdentity,
    identity::geometry_hash,
};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

struct Provider(Arc<AtomicUsize>);
impl TowerPack for Provider {
    fn prepare(&self, seed: u64) -> Result<PreparedMap, String> {
        self.0.fetch_add(1, Ordering::SeqCst);
        let mut map = TowerMap::decode(include_str!(
            "../../shared/tower-map/fixture-well-trial.json"
        ))?;
        map.id = "test-map-do-not-ship".into();
        map.spawn_seats.clear();
        for (id, room, surface, z) in [
            ("a", "F0/room", "F0/slab", 0),
            ("b", "F2/room", "F2/slab", 8000),
        ] {
            let mut slot_refs = Vec::new();
            for i in 1..=3 {
                let slot = format!("{id}-{i}");
                slot_refs.push(slot.clone());
                map.slots.push(Slot {
                    id: slot,
                    room_id: room.into(),
                    surface_id: surface.into(),
                    kind: "spawn".into(),
                    anchor_xyz: Point {
                        x: 1000 * i,
                        y: 27000,
                        z,
                    },
                });
            }
            map.spawn_seats.push(SpawnSeat {
                id: id.into(),
                home_room_id: room.into(),
                slot_refs,
            });
        }
        Ok(PreparedMap {
            identity: MapIdentity {
                seed_hex: format!("{seed:016x}"),
                recipe_id: "private-test-recipe".into(),
                recipe_version: "1".into(),
                config_hash: "0".repeat(64),
                rule_bundle_hashes: vec![],
                prefab_set_hash: "0".repeat(64),
                generator_build: "test".into(),
                prng_version: 1,
                map_schema_version: 1,
                attempt: 0,
                geometry_hash: geometry_hash(&serde_json::to_value(&map).unwrap())?,
                appearance_pack_hash: "0".repeat(64),
            },
            map,
        })
    }
}

async fn serve(s: Store) -> (std::net::SocketAddr, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, session_routes().with_state(s))
            .await
            .unwrap();
    });
    (address, task)
}

async fn send(
    address: std::net::SocketAddr,
    method: &str,
    path: &str,
    input: Option<Value>,
    token: Option<&str>,
    status: u16,
) -> (Value, String) {
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    let input = input.map(|v| v.to_string()).unwrap_or_default();
    let auth = token
        .map(|t| format!("Authorization: Bearer {t}\r\n"))
        .unwrap_or_default();
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{auth}\r\n{input}",
        input.len()
    );
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut bytes = Vec::new();
    stream.read_to_end(&mut bytes).await.unwrap();
    let response = String::from_utf8(bytes).unwrap();
    let (head, body) = response.split_once("\r\n\r\n").unwrap();
    assert_eq!(
        head.split_whitespace().nth(1).unwrap(),
        status.to_string(),
        "{method} {path}: {body}"
    );
    (serde_json::from_str(body).unwrap(), head.to_owned())
}

#[tokio::test]
async fn ordinary_http_prepare_once_archive_then_reconnect_without_provider() {
    let directory = std::env::temp_dir().join(format!("tower-http-{}", Uuid::new_v4()));
    let count = Arc::new(AtomicUsize::new(0));
    let mut store = Store::open(directory.clone()).unwrap();
    store
        .tower_packs
        .register("approved-test".into(), Arc::new(Provider(count.clone())));
    let (addr, task) = serve(store).await;
    let create = "/api/sessions";
    send(
        addr,
        "POST",
        create,
        Some(json!({"mode":"online","towerPackRef":"missing"})),
        None,
        503,
    )
    .await;
    send(
        addr,
        "POST",
        create,
        Some(json!({"mode":"online","towerPackRef":"approved-test","seed":42})),
        None,
        400,
    )
    .await;
    assert_eq!(count.load(Ordering::SeqCst), 0);
    assert_eq!(std::fs::read_dir(&directory).unwrap().count(), 0);
    let (one, _) = send(
        addr,
        "POST",
        create,
        Some(json!({"mode":"online","towerPackRef":"approved-test"})),
        None,
        200,
    )
    .await;
    let id = one["sessionId"].as_str().unwrap();
    let owner_a = one["token"].as_str().unwrap();
    let (two, _) = send(
        addr,
        "POST",
        &format!("{create}/{id}/join"),
        None,
        None,
        200,
    )
    .await;
    let owner_b = two["token"].as_str().unwrap();
    let state = format!("{create}/{id}/state");
    send(addr, "GET", &state, None, None, 401).await;
    let (a, headers) = send(addr, "GET", &state, None, Some(owner_a), 200).await;
    let (b, _) = send(addr, "GET", &state, None, Some(owner_b), 200).await;
    assert!(headers.to_lowercase().contains("cache-control: no-store"));
    assert_eq!(a["phase"], "setup");
    assert_eq!(a["mapInstanceId"], b["mapInstanceId"]);
    for (v, owner, floor) in [(&a, "p1", "F0"), (&b, "p2", "F2")] {
        assert_eq!(v["actors"].as_array().unwrap().len(), 3);
        assert_eq!(v["players"].as_array().unwrap().len(), 1);
        assert_eq!(v["seed"], 0);
        assert!(v["worldMap"].is_null());
        assert!(!v.to_string().contains("private-test-recipe"));
        for actor in v["actors"].as_array().unwrap() {
            assert_eq!(actor["owner"], owner);
            assert_eq!(actor["towerSpawn"]["floorId"], floor);
        }
    }
    send(
        addr,
        "GET",
        &format!("{create}/{id}/replay"),
        None,
        Some(owner_b),
        409,
    )
    .await;
    assert_eq!(count.load(Ordering::SeqCst), 1);
    task.abort();
    task.await.unwrap_err();
    let checkpoint: Value =
        serde_json::from_slice(&std::fs::read(directory.join(format!("{id}.json"))).unwrap())
            .unwrap();
    let hash = checkpoint
        .pointer("/checkpoint/towerBinding/source/archiveHash")
        .unwrap()
        .as_str()
        .unwrap();
    let archived = directory
        .join("tower-map-archive")
        .join(format!("{hash}.json"));
    assert!(archived.exists());
    let (addr, task) = serve(Store::open(directory.clone()).unwrap()).await;
    assert_eq!(
        send(addr, "GET", &state, None, Some(owner_a), 200).await.0,
        a
    );
    assert_eq!(
        send(addr, "GET", &state, None, Some(owner_b), 200).await.0,
        b
    );
    assert_eq!(count.load(Ordering::SeqCst), 1);
    let (legacy, _) = send(
        addr,
        "POST",
        create,
        Some(json!({"mode":"training"})),
        None,
        200,
    )
    .await;
    let (legacy_state, _) = send(
        addr,
        "GET",
        &format!("{create}/{}/state", legacy["sessionId"].as_str().unwrap()),
        None,
        legacy["token"].as_str(),
        200,
    )
    .await;
    assert_eq!(legacy_state["rooms"].as_array().unwrap().len(), 7);
    task.abort();
    task.await.unwrap_err();
    std::fs::remove_file(archived).unwrap();
    let error = Store::open(directory.clone()).err().unwrap().to_string();
    assert!(error.contains(hash));
    std::fs::remove_dir_all(directory).unwrap();
}
