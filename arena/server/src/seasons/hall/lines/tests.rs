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
    walk(&mut game, GUARD, Landing::Bridge);
    assert!(game.fight(&shoot).is_empty());
    assert_eq!(game.actors[ENEMY].hp, 75);
}
