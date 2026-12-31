use super::*;
use skyscraper_arena_server::{Point3Milli as Point, atrium::Channel};

const START: Point = Point {
    x: 19_200,
    y: 15_000,
    z: 0,
};

fn active() -> World {
    let mut w = game();
    advance(&mut w, 4);
    w
}

fn foot(w: &World) -> Point {
    w.guards().next().unwrap().hall_position()
}

#[test]
fn the_first_shot_still_lands_before_one_step_and_restarts_keep_the_foot() {
    let mut w = active();
    assert_eq!(foot(&w), START);
    let guard = w.guards().next().unwrap();
    let next = w.pve_next_position(guard, &w.actors["p1-guard"]);
    assert!(next.x < START.x && next.y > START.y);
    assert!(w.clear_line(ROOM, START, next, Channel::Walk));
    advance(&mut w, 1);
    assert_eq!(w.actors["p1-guard"].hp, 80);
    assert_eq!(foot(&w), next);
    let hall = w.hall(ROOM, "p1");
    let enemy = hall["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["owner"] == OWNER)
        .unwrap();
    assert_eq!(enemy["x"], next.x);
    assert_eq!(enemy["y"], next.y);
    let mut resumed: World = serde_json::from_slice(&serde_json::to_vec(&w).unwrap()).unwrap();
    assert_eq!(foot(&resumed), next);
    advance(&mut w, 2);
    advance(&mut resumed, 2);
    assert_eq!(json!(w), json!(resumed));
    assert_eq!(w.actors["p1-guard"].hp, 40);
}

#[test]
fn legacy_guards_still_fire_without_moving() {
    let mut save = json!(active());
    save["resource_pve"]
        .as_object_mut()
        .unwrap()
        .remove("mobile");
    let mut old: World = serde_json::from_value(save).unwrap();
    assert!(!old.pve_mobile());
    advance(&mut old, 2);
    assert_eq!(old.actors["p1-guard"].hp, 60);
    assert_eq!(foot(&old), START);
}

#[test]
fn a_preview_without_visible_encounters_keeps_the_mobile_policy() {
    let mut w = game();
    w.join("outside".into());
    let sight = w.sight("p2");
    assert!(sight.rooms.iter().all(|r| r.pve.is_none()));
    let preview = ResourcePoint::preview(&sight).unwrap();
    assert!(preview.mobile);
    assert!(preview.resource.guard.is_none());
}

#[test]
fn no_chase_when_the_target_is_down_or_on_another_floor() {
    let mut w = active();
    let a = w.actors.get_mut("p1-guard").unwrap();
    while a.walk_to(Landing::Bridge) != "idle" {}
    let guard = w.guards().next().unwrap();
    assert_eq!(w.pve_next_position(guard, &w.actors["p1-guard"]), START);
    let target = w.actors.get_mut("p1-guard").unwrap();
    target.hall_step = None;
    target.hp = 1;
    w.fight(&Default::default());
    assert_eq!(w.actors["p1-guard"].hp, 0);
    assert_eq!(foot(&w), START);
}
