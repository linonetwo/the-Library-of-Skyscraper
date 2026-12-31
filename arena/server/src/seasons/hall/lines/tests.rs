use super::*;
use crate::seasons::{hall::walk::Landing, orders::Order, schedule::Schedule};
use std::collections::BTreeMap;

const ROOM: Hex = Hex(2, 1);
const ENEMY: &str = "p2-scout";
const GUARD: &str = "p1-guard";
fn setup() -> World {
    let mut world = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    world.join("a".into());
    world.join("b".into());
    for id in [GUARD, ENEMY] {
        world.actors.get_mut(id).unwrap().room_id = ROOM;
    }
    world
}

fn walk(world: &mut World, id: &str, to: Landing) {
    let actor = world.actors.get_mut(id).unwrap();
    for _ in 0..60 {
        if actor.walk_to(to) == "idle" {
            return;
        }
    }
    panic!("did not reach destination");
}

#[test]
fn shared_contact_does_not_make_bridge_transparent() {
    let mut game = setup();
    walk(&mut game, ENEMY, Landing::Bridge);
    let shoot = BTreeMap::from([(GUARD.into(), Order::Attack(ENEMY.into()))]);
    assert!(!game.sight("p1").actors.iter().any(|a| a.id == ENEMY));
    assert_eq!(game.hall(ROOM, "p1")["actors"].as_array().unwrap().len(), 1);
    game.actors.get_mut("p1-scout").unwrap().room_id = ROOM;
    walk(&mut game, "p1-scout", Landing::Bridge);
    assert!(game.sight("p1").actors.iter().any(|a| a.id == ENEMY));
    assert_eq!(game.fight(&shoot)[GUARD], "cover");
    assert_eq!(game.actors[ENEMY].hp, 100);
    assert_eq!(game.hall(ROOM, "p1")["events"], serde_json::json!([]));
    walk(&mut game, GUARD, Landing::Bridge);
    assert!(game.fight(&shoot).is_empty());
    assert_eq!(game.actors[ENEMY].hp, 75);
    assert_eq!(game.hall(ROOM, "p1")["events"][0]["kind"], "melee");
}

#[test]
fn shelf_keeps_contact_and_fire_behind_the_corner() {
    for stop in [Landing::West, Landing::East] {
        let mut game = setup();
        walk(&mut game, ENEMY, Landing::Bridge);
        walk(&mut game, GUARD, stop);
        assert!(!game.spotter("p1")(&game.actors[ENEMY]));
        let shoot = BTreeMap::from([(GUARD.into(), Order::Attack(ENEMY.into()))]);
        assert_eq!(game.fight(&shoot)[GUARD], "cover");
        let saved = serde_json::to_value(&game).unwrap();
        let mut resumed: World = serde_json::from_value(saved).unwrap();
        assert_eq!(resumed.fight(&shoot)[GUARD], "cover");
        for _ in 0..4 {
            resumed
                .actors
                .get_mut(GUARD)
                .unwrap()
                .walk_to(Landing::Bridge);
        }
        assert!(resumed.spotter("p1")(&resumed.actors[ENEMY]));
        assert!(resumed.fight(&shoot).is_empty());
        assert_eq!(resumed.actors[ENEMY].hp, 75);
        assert_eq!(resumed.hall(ROOM, "p1")["events"][0]["kind"], "shot");
    }
}

#[test]
fn tower_owner_receives_the_actual_hit_without_an_actor_source() {
    let mut game = setup();
    game.join("witness".into());
    let site = game.sites.entry(ROOM).or_default();
    site.owner = Some("p1".into());
    site.tower = 100;
    game.fight(&BTreeMap::new());
    let owner = &game.hall(ROOM, "p1")["events"];
    assert_eq!(*owner, game.hall(ROOM, "p2")["events"]);
    assert_eq!(owner[0]["damage"], 20);
    assert!(owner[0]["source"].is_null());
    assert_eq!(game.hall(ROOM, "p3")["events"], serde_json::json!([]));
}

#[test]
fn volley_is_stable_for_both_sides_and_expires() {
    let mut game = setup();
    game.join("witness".into());
    game.actors.get_mut("p1-scout").unwrap().room_id = ROOM;
    let attack = Order::Attack(ENEMY.into());
    game.fight(&BTreeMap::from([
        (GUARD.into(), attack),
        ("p1-scout".into(), Order::Attack(ENEMY.into())),
    ]));
    let events = &game.hall(ROOM, "p1")["events"];
    assert_eq!(events.as_array().unwrap().len(), 2);
    assert_eq!(*events, game.hall(ROOM, "p2")["events"]);
    assert_eq!(events[0]["damage"], 25);
    assert_eq!(events[1]["damage"], 15);
    assert_ne!(events[0]["id"], events[1]["id"]);
    assert_eq!(game.hall(ROOM, "p3")["events"], serde_json::json!([]));
    game.actors.get_mut(GUARD).unwrap().room_id = Hex(0, 0);
    let later = &game.hall(ROOM, "p2")["events"];
    assert!(later[0]["source"].is_null());
    assert_eq!(later[1], events[1]);
    for _ in 0..3 {
        game.tick += 1;
        game.fight(&BTreeMap::new());
    }
    assert_eq!(game.hall(ROOM, "p2")["events"], serde_json::json!([]));
}

#[test]
fn distant_ground_contact_depends_on_actual_height_in_both_directions() {
    let mut game = setup();
    game.actors.get_mut(GUARD).unwrap().room_id = game.teams["p1"].player.home;
    assert!(game.visible("p1").contains(&ROOM));
    for goal in [Landing::Bridge, Landing::Ground] {
        loop {
            let ground = game.actors[ENEMY].hall_position().z == 0;
            assert_eq!(
                game.sight("p1").actors.iter().any(|a| a.id == ENEMY),
                ground
            );
            assert_eq!(
                !game.hall(ROOM, "p1")["actors"]
                    .as_array()
                    .unwrap()
                    .is_empty(),
                ground
            );
            if game.actors.get_mut(ENEMY).unwrap().walk_to(goal) == "idle" {
                break;
            }
        }
    }
}

#[test]
fn hidden_observer_does_not_move_the_shooter_or_change_damage() {
    let mut game = World::new(Schedule::new("test", 16).unwrap().current(0), 0);
    for i in 1..=10 {
        game.join(format!("user-{i}"));
    }
    game.actors.get_mut(GUARD).unwrap().room_id = ROOM;
    for i in 2..=10 {
        let scout = format!("p{i}-scout");
        walk(&mut game, &scout, Landing::Bridge);
        if i != 10 {
            game.actors.get_mut(&scout).unwrap().room_id = ROOM;
        }
    }
    // At step 49 the former 9→10 actor formation moved the guard by 800 mm
    // across the line of cover, changing a blocked attack into 25 damage.
    game.actors.get_mut(ENEMY).unwrap().hall_step = Some(49);
    let shoot = BTreeMap::from([(GUARD.into(), Order::Attack(ENEMY.into()))]);
    let before = game.hall(ROOM, "p1");
    let hit = game.fight(&shoot);
    let health = game.actors[ENEMY].hp;
    game.actors.get_mut(ENEMY).unwrap().hp = 100;
    game.actors.get_mut("p10-scout").unwrap().room_id = ROOM;
    assert!(!game.sight("p1").actors.iter().any(|a| a.id == "p10-scout"));
    assert_eq!(before, game.hall(ROOM, "p1"));
    assert_eq!(hit, game.fight(&shoot));
    assert_eq!(health, game.actors[ENEMY].hp);
}

#[test]
fn tower_spots_and_fires_from_the_same_point_but_does_not_extend_the_map() {
    let mut game = setup();
    game.actors.get_mut(GUARD).unwrap().room_id = game.teams["p1"].player.home;
    let site = game.sites.entry(ROOM).or_default();
    site.owner = Some("p1".into());
    site.tower = 100;
    walk(&mut game, ENEMY, Landing::Bridge);
    assert!(!game.sight("p1").actors.iter().any(|a| a.id == ENEMY));
    assert!(!game.tower_shot(&game.actors[ENEMY]));
    game.fight(&BTreeMap::new());
    assert_eq!(game.actors[ENEMY].hp, 100);
    game.actors.get_mut(ENEMY).unwrap().hall_step = Some(17);
    assert!(game.sight("p1").actors.iter().any(|a| a.id == ENEMY));
    assert!(game.tower_shot(&game.actors[ENEMY]));
    game.fight(&BTreeMap::new());
    assert_eq!(game.actors[ENEMY].hp, 80);
    let distant = Hex(10, 10);
    let site = game.sites.remove(&ROOM).unwrap();
    game.sites.insert(distant, site);
    game.actors.get_mut(ENEMY).unwrap().room_id = distant;
    assert!(!game.visible("p1").contains(&distant));
    assert!(!game.sight("p1").actors.iter().any(|a| a.id == ENEMY));
}

#[test]
fn presets_skip_covered_enemies_and_do_not_trace_losing_ties() {
    let mut game = setup();
    for id in ["p2-gatherer", "p2-guard"] {
        game.actors.get_mut(id).unwrap().room_id = ROOM;
    }
    walk(&mut game, "p2-gatherer", Landing::Bridge);
    game.actors.get_mut("p2-gatherer").unwrap().hp = 10;
    let index = crate::seasons::sight::Index::new(&game);
    let calls = std::cell::Cell::new(0);
    let enemy = index
        .weakest_enemy(ROOM, "p1", |target| {
            calls.set(calls.get() + 1);
            game.clear_shot(&game.actors[GUARD], target)
        })
        .unwrap();
    assert_eq!(enemy.id, "p2-guard");
    assert_eq!(calls.get(), 2);
    assert_eq!(
        game.orders(&BTreeMap::new())[GUARD],
        Order::Attack(enemy.id.clone())
    );
}
