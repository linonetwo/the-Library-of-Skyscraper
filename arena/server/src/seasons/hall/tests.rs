use super::*;
use crate::seasons::schedule::Schedule;
use skyscraper_arena_server::Point3Milli;
use std::collections::BTreeSet;

#[test]
fn bridge_pockets_are_fixed_from_one_to_seventy_two_teams() {
    let room = Hex(4, -2);
    let mut world = World::new(Schedule::new("test", 72).unwrap().current(0), 0);
    let mut feet = BTreeSet::new();
    for seat in 1..=72 {
        let team = world.join(format!("seat-{seat}"));
        for key in &world.teams[&team].actors {
            let actor = world.actors.get_mut(key).unwrap();
            actor.room_id = room;
            while actor.walk_to(walk::Landing::Bridge) != "idle" {}
            let p = actor.hall_position();
            assert_eq!(a::support_at(p), Some(a::Surface::Bridge));
            assert!(feet.insert((p.x, p.y)));
        }
        if [1, 2, 6, 72].contains(&seat) {
            assert_eq!(feet.len(), seat * 3);
            let view = world.hall(room, "p1");
            assert_eq!(view["actors"].as_array().unwrap().len(), seat * 3);
            assert_eq!(world.actors["p1-guard"].hall_position().x, 17_400);
            for &(x, y) in &feet {
                for &(u, v) in &feet {
                    assert!((x - u).pow(2) + (y - v).pow(2) <= 1800 * 1800);
                }
            }
        }
    }
    let a = world.actors["p1-guard"].hall_position();
    let b = world.actors["p2-guard"].hall_position();
    let c = world.actors["p2-scout"].hall_position();
    assert_eq!((b.x - a.x, b.y - a.y), (1200, 0));
    assert_eq!((c.x - a.x, c.y - a.y), (1200, -1200));
    let restored: World = serde_json::from_value(json!(world)).unwrap();
    assert_eq!(restored.hall(room, "p1"), world.hall(room, "p1"));
}

#[test]
fn checkpoint_freezes_bridge_columns_for_existing_and_late_seats() {
    use crate::seasons::disk::{Disk, Game};
    let dir = std::env::temp_dir().join(format!("hall-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    for (columns, expected) in [(false, [17_744, 17_890]), (true, [17_400, 18_600])] {
        let mut world = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
        world.bridge_columns = columns; // false omits the new field, like a pre-upgrade save.
        world.join("original".into());
        let guard = world.actors.get_mut("p1-guard").unwrap();
        while guard.walk_to(walk::Landing::Bridge) != "idle" {}
        disk.save(&Game::from_world(world)).unwrap();
        let mut restored = disk.load("test-0").unwrap().world;
        restored.join("late".into());
        let late = restored.actors.get_mut("p2-guard").unwrap();
        while late.walk_to(walk::Landing::Bridge) != "idle" {}
        assert_eq!(
            ["p1-guard", "p2-guard"].map(|id| restored.actors[id].hall_position().x),
            expected
        );
    }
    drop(disk);
    std::fs::remove_dir_all(dir).unwrap();
}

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
    data["layout"]
        .as_object_mut()
        .unwrap()
        .remove("reading_desk");
    let old: World = serde_json::from_value(data.clone()).unwrap();
    assert!(old.hall_plan(room).screens.is_empty());
    data.as_object_mut().unwrap().remove("layout");
    let earlier: World = serde_json::from_value(data).unwrap();
    assert_eq!(earlier.hall(room, "p1"), old.hall(room, "p1"));
    assert_eq!(game.hall_plan(room).screens.len(), 2);
}

#[test]
fn all_spawn_rings_get_a_real_archive_without_redecorating_old_games() {
    let mut workshops = 0;
    let calendar = Schedule::new("short", 256).unwrap();
    for opens in [0, 1798724640, 1798725600] {
        let world = World::new(calendar.current(opens), opens);
        let mut data = serde_json::to_value(&world).unwrap();
        data["layout"]
            .as_object_mut()
            .unwrap()
            .remove("reading_desk");
        let old: World = serde_json::from_value(data).unwrap();
        for i in 0..256 {
            let home = Hex::spawn(i);
            let room = Hex(home.0, home.1 + 1);
            let plan = world.hall_plan(room);
            assert!(world.archive_at(room).is_some());
            assert_eq!(plan.screens.len(), 2);
            if plan.floors[1]["kind"] == "energy" {
                workshops += 1;
                assert!(old.archive_at(room).is_none());
                let east = plan
                    .furniture
                    .iter()
                    .find(|f| f["cover"] == "hall:east")
                    .unwrap();
                assert_eq!(east["kind"], "SteamWall");
            }
        }
    }
    assert!(workshops > 0);
}
