use super::*;
use serde_json::{json, to_value};

fn request() -> Request {
    serde_json::from_value(json!({
        "recipe":{"version":1,"fixed":[{"x":0,"y":0,"kind":"library","floorHalfSize":3}],
                  "startRadius":1,"kinds":["energy"]},
        "seed":42,"bounds":{"x":0,"y":0,"width":2,"height":1}
    }))
    .unwrap()
}

#[test]
fn shared_editor_defaults_generate_all_four_kinds() {
    let mut input = request();
    input.recipe = serde_json::from_str(include_str!("../../../shared/pcg-default.json")).unwrap();
    input.bounds.width = 64;
    let map = input.generate().unwrap();
    assert_eq!(map.rooms[0].zone, "fixed");
    assert_eq!(map.rooms[0].kind, "library");
    let generated: std::collections::BTreeSet<_> = map.rooms[1..]
        .iter()
        .map(|room| room.kind.as_str())
        .collect();
    assert_eq!(
        generated,
        ["library", "energy", "habitat", "reading"].into()
    );
}

#[test]
fn editor_vector_and_seed_roundtrip() {
    let input = request();
    let mut replay: Request = serde_json::from_value(to_value(&input).unwrap()).unwrap();
    replay.seed = Seed::Hex("000000000000002A".into());
    let actual = to_value(input.generate().unwrap()).unwrap();
    assert_eq!(actual, to_value(replay.generate().unwrap()).unwrap());
    assert_eq!(
        actual,
        json!({
            "version":"library-v5.0","units":"tile","floor":0,
            "rooms":[
                {"id":"pcg:0:0","x":0,"y":0,"zone":"fixed","kind":"library","center":{"x":0,"y":0},"floorHalfSize":3},
                {"id":"pcg:1:0","x":1,"y":0,"zone":"start","kind":"energy","center":{"x":8,"y":0},"floorHalfSize":2}
            ],
            "links":[{"from":"pcg:0:0","to":"pcg:1:0","points":[{"x":0,"y":0},{"x":8,"y":0}]}]
        })
    );
}

#[test]
fn independent_windows_seams_and_layers() {
    let mut input = request();
    input.recipe.kinds.push("farm".into());
    input.bounds = Bounds {
        x: -4,
        y: -2,
        width: 9,
        height: 5,
    };
    let big = input.generate().unwrap();
    assert_eq!(big.links.len(), 76);
    assert_eq!(big.route("pcg:4:2", "pcg:-4:-2").unwrap().len(), 13);
    assert!(big.route("missing", "missing").is_err());
    for room in big.rooms.iter().rev() {
        let mut single = input.clone();
        single.bounds = Bounds {
            x: room.x,
            y: room.y,
            width: 1,
            height: 1,
        };
        assert_eq!(&single.generate().unwrap().rooms[0], room);
    }
    for x in [0, -4] {
        let mut window = input.clone();
        window.bounds.x = x;
        window.bounds.width = 5;
        let part = window.generate().unwrap();
        assert_eq!(part.links.len(), 40);
        assert!(part.links.iter().all(|link| big.links.contains(link)));
    }
    input.seed = Seed::Hex("ffffffffffffffff".into());
    let changed = input.generate().unwrap();
    assert_eq!(big.rooms[22].zone, "fixed");
    assert_eq!(big.rooms[22], changed.rooms[22]);
    for zone in ["start", "explore"] {
        assert!(
            big.rooms
                .iter()
                .zip(&changed.rooms)
                .any(|(a, b)| a.zone == zone && a != b)
        );
    }
    input.floor = 1;
    let upstairs = input.generate().unwrap();
    assert_eq!(upstairs.rooms[22].zone, "start");
    assert_eq!(upstairs.rooms[22].id, "pcg:F1:0:0");
}

#[test]
fn rejects_malformed_or_excessive_work_before_generation() {
    for (field, value) in [
        ("width", 0),
        ("width", 4097),
        ("x", 100000),
        ("x", i32::MAX),
        ("y", i32::MIN),
    ] {
        let mut wire = to_value(request()).unwrap();
        wire["bounds"][field] = json!(value);
        assert!(
            serde_json::from_value::<Request>(wire)
                .unwrap()
                .generate()
                .is_err()
        );
    }
    let mut input = request();
    input.recipe.fixed.push(input.recipe.fixed[0].clone());
    assert!(input.generate().is_err());
    input.recipe.fixed.clear();
    input.seed = Seed::Hex("not-a-seed".into());
    assert!(input.generate().is_err());
    input.seed = Seed::Number(0);
    input.recipe.kinds.clear();
    assert!(input.generate().is_err());
}
