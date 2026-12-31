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
    let mut world = World::new(Schedule::new("test", 256).unwrap().current(0), 0);
    for seat in 1..=256 {
        world.join(format!("ticket-{seat}"));
    }
    let mut occupied = BTreeSet::new();
    for actor in world.actors.values_mut() {
        for owner in [actor.owner.clone(), actor.owner.replacen('p', "bot-", 1)] {
            actor.owner = owner;
            let start = actor.hall_position();
            assert!(occupied.insert((start.x, start.y)));
            assert_eq!(a::support_at(start), Some(a::Surface::Floor(0)));
            for goal in [walk::Landing::Upper, walk::Landing::Ground] {
                loop {
                    let from = actor.hall_position();
                    if actor.walk_to(goal) == "idle" {
                        break;
                    }
                    let to = actor.hall_position();
                    if from == start || to == start {
                        assert!((to.x - from.x).pow(2) + (to.y - from.y).pow(2) <= 2000 * 2000);
                    }
                    assert_eq!(
                        a::trace(from, to, a::Channel::Walk),
                        Ok(()),
                        "{from:?} → {to:?}"
                    );
                }
            }
            assert_eq!(actor.hall_position(), start);
        }
    }
    assert_eq!(occupied.len(), 2 * 768);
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
    assert_eq!(walk::surface(actor.hall_position()), "stair");
    let json = serde_json::to_string(&actor).unwrap();
    actor = serde_json::from_str(&json).unwrap();
    for goal in [West, Bridge, East, Upper, Ground] {
        for _ in 0..60 {
            if actor.walk_to(goal) == "idle" {
                break;
            }
        }
        let p = actor.hall_position();
        match goal {
            West | East => assert_eq!(a::support_at(p), Some(a::Surface::Floor(1))),
            Bridge => assert_eq!(walk::surface(p), "bridge"),
            Upper => assert_eq!(p.z, 10_000),
            Ground => assert_eq!(actor.hall_step, None),
        }
    }
}

#[test]
fn old_recipe_keeps_the_original_empty_landings() {
    let mut game = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    game.join("first".into());
    let room = game.teams["p1"].player.home;
    let mut data = serde_json::to_value(&game).unwrap();
    data["layout"].as_object_mut().unwrap().remove("screens");
    let old: World = serde_json::from_value(data.clone()).unwrap();
    assert!(old.hall_plan(room).screens.is_empty());
    data.as_object_mut().unwrap().remove("layout");
    let earlier: World = serde_json::from_value(data).unwrap();
    assert_eq!(earlier.hall(room, "p1"), old.hall(room, "p1"));
    assert_eq!(game.hall_plan(room).screens.len(), 2);
}
