use serde_json::{Value, json};
use skyscraper_arena_server::tower::{
    asset::TowerMap,
    identity::{canonical_bytes, geometry_hash},
    study::{SOURCE, TowerStudy, held_study},
};
const HASH: &str = "d785052b51a2343edb1f2ffe8ad5794665852bf9aa91c8dd8bdcf143d3dc778d";
#[test]
fn typed_roundtrip_matches_shared_ts_golden() {
    let source: Value = serde_json::from_str(SOURCE).unwrap();
    let map = TowerMap::decode(SOURCE).unwrap();
    let exported = serde_json::to_string(&map).unwrap();
    let reloaded = TowerMap::decode(&exported).unwrap();
    let golden: Value = serde_json::from_str(include_str!(
        "../../shared/tower-map/identity-v1-golden.json"
    ))
    .unwrap();
    for value in [
        source,
        serde_json::to_value(map).unwrap(),
        serde_json::to_value(reloaded).unwrap(),
    ] {
        assert_eq!(geometry_hash(&value).unwrap(), HASH);
        assert_eq!(canonical_bytes(&value).unwrap().len(), 12155);
    }
    assert_eq!(golden["geometryHash"], HASH);
    println!("tower fixture canonical: 12155 bytes, SHA256={HASH}");
}
#[test]
fn sets_sort_but_semantic_sequences_keep_order() {
    let mut value: Value = serde_json::from_str(SOURCE).unwrap();
    value["surfaces"].as_array_mut().unwrap().reverse();
    value["surfaces"][0]["cellsOrStrip"]
        .as_array_mut()
        .unwrap()
        .reverse();
    value["zones"][0]["floorIds"]
        .as_array_mut()
        .unwrap()
        .reverse();
    value["portals"][0]["from"]["edgeCells"]
        .as_array_mut()
        .unwrap()
        .reverse();
    assert_eq!(geometry_hash(&value).unwrap(), HASH);
    assert_ne!(
        canonical_bytes(&json!({"path":[1,2]})).unwrap(),
        canonical_bytes(&json!({"path":[2,1]})).unwrap()
    );
    value["markers"][0]["point"]["x"] = json!(11001);
    assert_ne!(geometry_hash(&value).unwrap(), HASH);
}
#[test]
fn decode_rejects_wrong_schema_primitives_and_invalid_anchors() {
    for (key, invalid) in [("mapSchemaVersion", json!(2)), ("id", json!(17))] {
        let mut value: Value = serde_json::from_str(SOURCE).unwrap();
        value[key] = invalid;
        assert!(TowerMap::decode(&value.to_string()).is_err());
    }
    let mut value: Value = serde_json::from_str(SOURCE).unwrap();
    value["surfaces"][0]["plane"] = json!({"kind":"ramp","z":0});
    assert!(TowerMap::decode(&value.to_string()).is_err());
    let mut value: Value = serde_json::from_str(SOURCE).unwrap();
    value["slots"][0]["anchorXYZ"]["z"] = json!(1);
    assert!(TowerMap::decode(&value.to_string()).is_err());
    assert!(canonical_bytes(&json!({"x":1.5})).is_err());
    assert!(canonical_bytes(&json!({"x":9007199254740992_i64})).is_err());
}
#[test]
fn study_is_one_held_public_instance_with_supported_subjects() {
    let a = held_study();
    let b = held_study();
    assert!(std::sync::Arc::ptr_eq(&a, &b));
    let study = TowerStudy::load().unwrap();
    assert_eq!(study.map_instance_id, format!("study:well-m0:{HASH}"));
    assert_eq!(study.view_scope, "public-fixture");
    for subject in &study.subject_poses {
        assert!(
            study
                .map
                .supports(&subject.surface_id, &subject.room_id, &subject.point)
        );
    }
    assert_eq!(study.geometry_hash, b.geometry_hash);
    assert_eq!(study.subject_poses.len(), 4);
}
