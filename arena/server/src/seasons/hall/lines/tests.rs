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
