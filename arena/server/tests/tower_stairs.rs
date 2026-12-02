use serde_json::Value;
use skyscraper_arena_server::tower::{
    asset::{Solid, TowerMap},
    stairs::{BakedStair, bake_generated_stair},
};
const SOURCE: &str = include_str!("fixtures/generated-north-stair.json");

fn geometries() -> (TowerMap, Value) {
    let generated: Value = serde_json::from_str(SOURCE).unwrap();
    let mut map =
        TowerMap::decode(include_str!("../../shared/tower-map/fixture-well.json")).unwrap();
    let mut surfaces = Vec::new();
    let mut rooms = Vec::new();
    for (i, room) in generated["rooms"].as_array().unwrap().iter().enumerate() {
        let id = room["id"].as_str().unwrap();
        let b: [i64; 4] = serde_json::from_value(room["bounds"].clone()).unwrap();
        let runs: Vec<_> = (b[1]..b[3])
            .map(|v| skyscraper_arena_server::tower::asset::Run {
                v,
                u_min: b[0],
                u_max: b[2],
            })
            .collect();
        let mut r = map.rooms[i].clone();
        r.id = id.into();
        r.footprint_runs = runs.clone();
        let mut s = map.surfaces[i].clone();
        s.id = format!("{id}/slab");
        s.room_id = id.into();
        s.cells_or_strip = runs;
        rooms.push(r);
        surfaces.push(s);
    }
    map.rooms = rooms;
    map.surfaces = surfaces;
    map.solids.clear();
    map.slots.clear();
    map.spawn_seats.clear();
    map.markers.clear();
    // The existing gated lift is deliberately left closed and cannot
    // affect the independently baked stair. No portal participates in bake.
    assert!(
        map.portals
            .iter()
            .any(|p| p.kind == "lift" && p.gate_ref.is_some())
    );
    (map, generated["stair"].clone())
}

fn bake(map: &TowerMap, stair: Value) -> Result<BakedStair, String> {
    bake_generated_stair(
        map,
        serde_json::from_value(stair).unwrap(),
        format!("{}/slab", map.rooms[0].id),
        format!("{}/slab", map.rooms[1].id),
    )
}

#[test]
fn generated_f0_f1_landings_support_continuous_forward_and_reverse_motion() {
    let (map, stair) = geometries();
    let flight = bake(&map, stair).unwrap();
    assert_eq!(flight.id(), "stair/north/F0-F1");
    assert_eq!(flight.joint_pads().len(), 2);
    let length = flight.total_milli();
    assert_eq!(length, 24396);
    assert_eq!(flight.sample(0, false).standing.unwrap().floor_id, "F0");
    assert_eq!(
        flight.sample(length, false).standing.unwrap().floor_id,
        "F1"
    );
    assert_eq!(flight.sample(length, true).standing.unwrap().floor_id, "F0");
    assert!(flight.sample(length - 1, false).standing.is_none());
    let mut last = flight.sample(0, false).point;
    for d in 1..=length {
        let a = flight.sample(d, false);
        let b = flight.sample(length - d, true);
        let position = |p: &skyscraper_arena_server::tower::asset::Point| (p.x, p.y, p.z);
        assert_eq!(position(&a.point), position(&b.point));
        assert_eq!(a.support_id, b.support_id);
        assert!(a.point.z >= last.z && a.point.z - last.z <= 1);
        assert!((a.point.x - last.x).abs() <= 1 && (a.point.y - last.y).abs() <= 1);
        last = a.point;
    }
}

#[test]
fn refuses_a_blocked_sweep_or_an_unsupported_landing() {
    let (mut map, stair) = geometries();
    map.solids.push(serde_json::from_value::<Solid>(serde_json::json!({
        "id":"headroom-obstacle","shape":{"kind":"box","xMin":19800,"xMax":20200,"yMin":2000,"yMax":2200},
        "zRange":{"min":3000,"max":3500},"moveMask":1,"sightMask":1,"visualRef":"test"
    })).unwrap());
    assert!(bake(&map, stair.clone()).unwrap_err().contains("clearance"));
    map.solids.clear();
    map.surfaces[1].cells_or_strip.retain(|r| r.v != 4);
    assert!(bake(&map, stair).unwrap_err().contains("legal landings"));
}
