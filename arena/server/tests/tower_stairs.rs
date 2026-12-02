use serde_json::Value;
use skyscraper_arena_server::tower::{
    asset::{Solid, TowerMap},
    stairs::{BakeLimits, BakedStair, Facing, Landing, RegisteredSocket, bake_generated_stair},
};
const SOURCE: &str = include_str!("fixtures/generated-north-stair.json");

fn geometries(source: &str) -> (TowerMap, Value) {
    let generated: Value = serde_json::from_str(source).unwrap();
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

// Trusted records are derived from selected room sockets, independently
// of the connection proposal. Only the support surface ID is baked here.
fn sockets(source: &str, inset: i64) -> Vec<RegisteredSocket> {
    let generated: Value = serde_json::from_str(source).unwrap();
    generated["rooms"]
        .as_array()
        .unwrap()
        .iter()
        .map(|room| {
            let socket = &room["socket"];
            let room_id = room["id"].as_str().unwrap();
            let num = |axis: &str| socket[axis].as_i64().unwrap();
            let facing = serde_json::from_value::<Facing>(socket["facing"].clone()).unwrap();
            let boundary = skyscraper_arena_server::tower::asset::Point {
                x: num("x") * 1000,
                y: num("y") * 1000,
                z: num("z"),
            };
            let inward = if facing == Facing::North {
                inset
            } else {
                -inset
            };
            RegisteredSocket {
                facing,
                boundary_anchor_milli: boundary.clone(),
                landing: Landing {
                    socket_id: socket["id"].as_str().unwrap().into(),
                    floor_id: room["floorId"].as_str().unwrap().into(),
                    room_id: room_id.into(),
                    surface_id: format!("{room_id}/slab"),
                    point: skyscraper_arena_server::tower::asset::Point {
                        x: num("x") * 1000,
                        y: boundary.y + inward,
                        z: num("z"),
                    },
                },
            }
        })
        .collect()
}
fn bake(map: &TowerMap, stair: Value) -> Result<BakedStair, String> {
    bake_generated_stair(
        map,
        serde_json::from_value(stair).unwrap(),
        &sockets(SOURCE, 0),
        BakeLimits {
            max_grade_permille: 250,
            landing_inset_milli: 0,
        },
    )
}

#[test]
fn generated_f0_f1_landings_support_continuous_forward_and_reverse_motion() {
    let (map, stair) = geometries(SOURCE);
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
    let (mut map, stair) = geometries(SOURCE);
    map.solids.push(serde_json::from_value::<Solid>(serde_json::json!({
        "id":"headroom-obstacle","shape":{"kind":"box","xMin":19800,"xMax":20200,"yMin":2000,"yMax":2200},
        "zRange":{"min":3000,"max":3500},"moveMask":1,"sightMask":1,"visualRef":"test"
    })).unwrap());
    assert!(bake(&map, stair.clone()).unwrap_err().contains("clearance"));
    map.solids.clear();
    map.surfaces[1].cells_or_strip.retain(|r| r.v != 4);
    assert!(bake(&map, stair).unwrap_err().contains("legal landings"));
}

#[test]
fn only_registered_socket_normals_and_approved_grades_can_bake() {
    let (map, stair) = geometries(SOURCE);
    let mut invalid = stair.clone();
    invalid["from"]["socketId"] = serde_json::json!("not-a-socket");
    assert!(bake(&map, invalid).unwrap_err().contains("unregistered"));
    let mut invalid = stair.clone();
    invalid["from"]["facing"] = serde_json::json!("south");
    assert!(
        bake(&map, invalid)
            .unwrap_err()
            .contains("registered room opening")
    );

    let mut invalid = stair.clone();
    invalid["centerlineMilli"][1]["y"] = serde_json::json!(6000);
    invalid["supports"][0]["to"]["y"] = serde_json::json!(6000);
    invalid["supports"][1]["from"]["y"] = serde_json::json!(6000);
    assert!(bake(&map, invalid).unwrap_err().contains("opening normals"));

    let result = bake_generated_stair(
        &map,
        serde_json::from_value(stair).unwrap(),
        &sockets(SOURCE, 0),
        BakeLimits {
            max_grade_permille: 199,
            landing_inset_milli: 0,
        },
    );
    assert!(result.unwrap_err().contains("grade exceeds"));
}

#[test]
fn actual_seed_two_south_stair_uses_room_interior_not_door_boundary() {
    let source = include_str!("fixtures/generated-south-stair.json");
    let (map, stair) = geometries(source);
    let registered = sockets(source, 1000);
    let limits = BakeLimits {
        max_grade_permille: 250,
        landing_inset_milli: 1000,
    };
    let run = |stair: Value| {
        bake_generated_stair(
            &map,
            serde_json::from_value(stair).unwrap(),
            &registered,
            limits,
        )
    };
    let flight = run(stair.clone()).unwrap();
    for reverse in [false, true] {
        let start = flight.sample(0, reverse);
        let arrival = flight.sample(flight.total_milli(), reverse);
        assert_eq!(start.point.y, 91000);
        assert_eq!(arrival.point.y, 91000);
        assert_eq!(
            arrival.standing.unwrap().floor_id,
            if reverse { "F0" } else { "F1" }
        );
        assert!(
            flight
                .sample(flight.total_milli() - 1, reverse)
                .standing
                .is_none()
        );
    }
    let mut wrong = stair;
    wrong["to"]["boundaryAnchorMilli"]["y"] = serde_json::json!(91000);
    assert!(run(wrong).unwrap_err().contains("registered room opening"));
}
