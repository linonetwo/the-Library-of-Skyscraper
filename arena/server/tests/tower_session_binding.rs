use serde_json::{Value, json};
use skyscraper_arena_server::{
    Command, Mode, Session, SessionCheckpoint,
    tower::{
        asset::{Point, Slot, SpawnSeat, TowerMap},
        binding::MapIdentity,
        identity,
    },
};

const STUDY: &str = include_str!("../../shared/tower-map/fixture-well.json");
const TRIAL: &str = include_str!("../../shared/tower-map/fixture-well-trial.json");

fn identity_for(map: &TowerMap) -> MapIdentity {
    MapIdentity {
        seed_hex: "fedcba9876543210".into(),
        recipe_id: "test-only".into(),
        recipe_version: "1".into(),
        config_hash: "0".repeat(64),
        rule_bundle_hashes: vec![],
        prefab_set_hash: "0".repeat(64),
        generator_build: "test".into(),
        prng_version: 1,
        map_schema_version: 1,
        attempt: 0,
        geometry_hash: identity::geometry_hash(&serde_json::to_value(map).unwrap()).unwrap(),
        appearance_pack_hash: "0".repeat(64),
    }
}

/// Test seating against declared real surfaces. This is not a released map:
/// in particular F2 is used to exercise nonzero-z spawn without claiming
/// any competitive balance or adding a second home to the trial.
fn generated_test_package() -> TowerMap {
    let mut map = TowerMap::decode(TRIAL).unwrap();
    map.id = "test-spawn-registration".into();
    map.spawn_seats.clear();
    for (name, room, surface, y, z) in [
        ("b", "F2/room", "F2/slab", 28000, 8000),
        ("a", "F0/room", "F0/slab", 2000, 0),
    ] {
        let mut slot_refs = Vec::new();
        for n in [3, 2, 1] {
            let id = format!("{name}-spawn-{n}");
            slot_refs.push(id.clone());
            map.slots.push(Slot {
                id,
                room_id: room.into(),
                surface_id: surface.into(),
                anchor_xyz: Point { x: 1000 * n, y, z },
                kind: "spawn".into(),
            });
        }
        map.spawn_seats.push(SpawnSeat {
            id: name.into(),
            home_room_id: room.into(),
            slot_refs,
        });
    }
    map
}

fn start(map: TowerMap) -> Result<Session, String> {
    let identity = identity_for(&map);
    Session::new_tower_bound("session".into(), Mode::Online, map, identity)
}

#[test]
fn generated_map_assigns_two_full_squads_to_distinct_real_home_surfaces() {
    let mut s = start(generated_test_package()).unwrap();
    assert_eq!(s.join("owner-a".into()).unwrap(), "p1");
    assert!(s.join("owner-a".into()).is_err());
    assert_eq!(s.join("owner-b".into()).unwrap(), "p2");
    assert!(s.join("overflow".into()).is_err());
    assert_eq!(s.tokens["owner-a"], "p1");
    assert_eq!(s.tokens["owner-b"], "p2");

    let snapshot = s.snapshot();
    assert_eq!(snapshot.simulation_version, 9);
    assert_eq!(snapshot.phase, "setup");
    assert!(
        snapshot.world_map.is_null()
            && snapshot.buildings.is_empty()
            && snapshot.enemies.is_empty()
    );
    assert_eq!(snapshot.seed, 0);
    assert_eq!(snapshot.actors.len(), 6);
    let (held, registered) = s.tower_map().unwrap();
    assert_eq!(registered.geometry_hash, identity_for(held).geometry_hash);
    for (owner, seat, floor, surface, z) in [
        ("p1", "a", "F0", "F0/slab", 0),
        ("p2", "b", "F2", "F2/slab", 8000),
    ] {
        for (role, n) in [("scout", 1), ("gatherer", 2), ("guard", 3)] {
            let a = snapshot
                .actors
                .iter()
                .find(|a| a.owner == owner && a.role == role)
                .unwrap();
            let birth = a.tower_spawn.as_ref().unwrap();
            assert_eq!(birth.slot_id, format!("{seat}-spawn-{n}"));
            assert_eq!(a.room_id, format!("{floor}/room"));
            assert_eq!(birth.floor_id, floor);
            assert_eq!(birth.surface_id, surface);
            assert_eq!(a.world_height_milli, Some(z));
            assert!(held.supports(surface, &a.room_id, &birth.point));
        }
    }
    assert!(
        s.command(
            "p1",
            Command::Move {
                actor_id: "p1-scout".into(),
                room_id: "room-0".into()
            }
        )
        .is_err()
    );
    assert!(s.export_replay().is_err());
    s.advance();
    s.advance_scripted(vec![]);
    let encoded = serde_json::to_value(s.checkpoint()).unwrap();
    let mut restored = restore(encoded.clone()).unwrap();
    assert_eq!(restored.seed, 0xfedcba9876543210);
    assert_eq!(
        serde_json::to_value(restored.snapshot()).unwrap(),
        serde_json::to_value(&snapshot).unwrap()
    );
    let separate = start(generated_test_package()).unwrap().snapshot();
    assert_ne!(separate.map_instance_id, snapshot.map_instance_id);
    let mut mismatched = encoded.clone();
    mismatched["towerBinding"]["identity"]["geometryHash"] = json!("wrong");
    assert!(restore(mismatched).is_err());
    let mut wrong_spawn = encoded;
    wrong_spawn["snapshot"]["actors"][0]["towerSpawn"]["surfaceId"] = json!("F2/slab");
    assert!(restore(wrong_spawn).is_err());
}

fn restore(saved: Value) -> Result<Session, String> {
    let checkpoint: SessionCheckpoint = serde_json::from_value(saved).map_err(|e| e.to_string())?;
    Session::from_checkpoint(checkpoint)
}

#[test]
fn existing_tower_assets_and_blocked_spawns_are_not_competitive_seating() {
    for source in [STUDY, TRIAL] {
        let error = start(TowerMap::decode(source).unwrap()).err().unwrap();
        assert!(error.contains("spawn"));
    }
    let mut blocked = generated_test_package();
    blocked
        .slots
        .iter_mut()
        .find(|s| s.id == "b-spawn-1")
        .unwrap()
        .anchor_xyz = Point {
        x: 5000,
        y: 14000,
        z: 8000,
    }; // Original F2 bookshelf.
    assert!(
        start(blocked)
            .err()
            .unwrap()
            .contains("illegal tower spawn slot")
    );
    let mut legacy = Session::new("legacy".into(), Mode::Online, 42);
    legacy.join("owner".into()).unwrap();
    let snapshot = serde_json::to_value(legacy.snapshot()).unwrap();
    assert!(snapshot.get("mapInstanceId").is_none());
    assert!(snapshot["actors"][0].get("towerSpawn").is_none());
    assert_eq!(snapshot["actors"][0]["roomId"], "room-0");
    let mut replay = legacy.export_replay().unwrap();
    replay.simulation_version = 9;
    assert!(
        Session::from_replay(&replay)
            .err()
            .unwrap()
            .contains("map-bound")
    );
}
