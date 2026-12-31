use super::*;
use crate::seasons::schedule::Schedule;
use skyscraper_arena_server::Point3Milli;
use std::collections::BTreeSet;

#[test]
fn editor_layout_and_occupants_survive_checkpoint() {
    let mut world = World::new(Schedule::new("test", 256).unwrap().current(0), 0);
    let player = world.join("original".into());
    let home = world.teams[&player].player.home;
    world.layout.seed = Some(pcg::Seed::Number(1229));
    world.layout.recipe.fixed.push(pcg::Fixed {
        floor: 1,
        x: home.0,
        y: home.1,
        kind: "reading".into(),
        floor_half_size: 2,
    });
    let view = world.hall(home, &player);
    assert_eq!(view["floors"][1]["kind"], "reading");
    assert_eq!(view["floors"][1]["zone"], "fixed");
    assert_eq!(view["actors"].as_array().unwrap().len(), 3);
    let saved: World = serde_json::from_value(serde_json::to_value(&world).unwrap()).unwrap();
    assert_ne!(
        saved.hall(Hex(-90, 80), &player)["layoutId"],
        view["layoutId"]
    );
    assert_eq!(saved.hall(home, &player), view);
    for item in view["furniture"].as_array().unwrap() {
        let p: Point3Milli = serde_json::from_value(item.clone()).unwrap();
        assert!(a::support_at(p).is_some());
    }
}

#[test]
fn dense_formation_stays_on_the_ground() {
    let mut occupied = BTreeSet::new();
    for (x, y) in furnishing::formation(768) {
        assert!(occupied.insert((x, y)));
        assert_eq!(
            a::support_at(Point3Milli { x, y, z: 0 }),
            Some(a::Surface::Floor(0))
        );
    }
}

#[test]
fn route_resumes_on_stairs_and_returns_to_ground() {
    use walk::Landing::*;
    let mut world = World::new(Schedule::new("test", 256).unwrap().current(0), 0);
    world.join("original".into());
    let key = "p1-scout";
    for _ in 0..15 {
        world.actors.get_mut(key).unwrap().walk_to(Upper);
    }
    let mut actor = world.actors.remove(key).unwrap();
    assert_eq!(walk::surface(actor.hall_position(0, 0)), "stair");
    let json = serde_json::to_string(&actor).unwrap();
    actor = serde_json::from_str(&json).unwrap();
    for goal in [Bridge, Upper, Ground] {
        for _ in 0..60 {
            if actor.walk_to(goal) == "idle" {
                break;
            }
        }
        let p = actor.hall_position(18_000, 15_000);
        match goal {
            Bridge => assert_eq!(walk::surface(p), "bridge"),
            Upper => assert_eq!(p.z, 10_000),
            Ground => assert_eq!(actor.hall_step, None),
        }
    }
}
