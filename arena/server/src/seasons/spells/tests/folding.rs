use super::*;
use crate::seasons::pages::Operation;

pub(super) fn learned() -> World {
    let mut w = world();
    let shelf = Hex(4, 0)
        .near(2)
        .find(|&h| w.local_archive(h).is_some())
        .unwrap();
    let reader = w.actors.get_mut("p1-gatherer").unwrap();
    reader.room_id = shelf;
    reader.cargo = 5;
    for _ in 0..24 {
        reader.walk_to(crate::seasons::hall::walk::Landing::West);
    }
    assert_eq!(
        w.read_page("p1-gatherer", shelf, Operation::ScanShelf),
        None
    );
    assert_eq!(w.blink_view("p1")["known"], false);
    assert_eq!(
        w.read_page("p1-gatherer", shelf, Operation::IdentifyShelf),
        None
    );
    assert_eq!(w.blink_view("p1")["known"], true);
    assert_eq!(w.blink_view("p2")["known"], false);
    w
}

pub(super) fn fold(tick: u64, target: &str) -> Outcome {
    let mut out = aim(tick, GUARD, target);
    out.intents[0].action = serde_json::from_value(json!({
        "type":"cast","skillId":"blink","targetId":target
    }))
    .unwrap();
    out.chants[0].steps = serde_json::from_value(json!([
        {"op":"observe"},{"op":"pipeline","from":0},{"op":"decorator","from":1}
    ]))
    .unwrap();
    out
}

#[test]
fn blink_locks_the_destination_and_pays_once_across_restart() {
    let mut w = learned();
    let point = w.landings(&w.actors[GUARD]).next().unwrap();
    let energy = w.teams["p1"].ink.energy;
    step(&mut w, fold(0, &point.id()), Outcome::default());
    assert_eq!(w.hall(ROOM, "p1")["casts"][0]["damage"], 0);
    assert_eq!(
        w.hall(ROOM, "p1")["casts"][0]["destination"],
        json!(point.point)
    );
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    wait(&mut w);
    assert_eq!(w.actors[GUARD].hall_step, None);
    wait(&mut w);
    assert_eq!(w.actors[GUARD].hall_position(), point.point);
    assert_eq!(w.teams["p1"].ink.energy, energy - 1);
    assert_eq!(w.blink_view("p1")["readyTick"], 9);
    let receipt = &w.state("p1")["ink"]["last"];
    assert_eq!(receipt["skillId"], "blink");
    assert_eq!(receipt["impact"], json!(point.point));
    assert_eq!(receipt["damage"], 0);
    assert_eq!(receipt["tick"], 3);
    assert_eq!(
        w.timeline("p1", Default::default())["frames"][2]["spell"],
        *receipt
    );
}

#[test]
fn unread_book_and_off_route_id_do_not_charge_energy() {
    for mut w in [world(), learned()] {
        let initial = w.teams["p1"].ink.energy;
        step(&mut w, fold(0, "hall-step:9999"), Outcome::default());
        assert_eq!(w.teams["p1"].ink.energy, initial);
        assert!(!w.teams["p1"].ink.casting());
        assert!(w.spell_view(ROOM, "p1").is_empty());
    }
}

#[test]
fn lost_footing_and_incomplete_chant_fold_back_without_impact() {
    for miss in ["surfaceBlocked", "chantMismatch"] {
        let mut w = learned();
        let mut action = fold(0, "hall-step:1");
        if miss == "chantMismatch" {
            action.chants[0].steps.pop();
        }
        step(&mut w, action, Outcome::default());
        if miss == "surfaceBlocked" {
            w.actors.get_mut(GUARD).unwrap().hall_step = Some(3);
        }
        let at = w.actors[GUARD].hall_position();
        wait(&mut w);
        wait(&mut w);
        assert_eq!(w.actors[GUARD].hall_position(), at);
        let last = &w.state("p1")["ink"]["last"];
        assert_eq!(last["phase"], "rejected");
        assert_eq!(last["reason"], miss);
        assert_eq!(last["impact"], Value::Null);
        assert_eq!(w.spell_view(ROOM, "p1")[0]["impact"], Value::Null);
    }
}

#[test]
fn simultaneous_ink_hits_before_the_guard_changes_position() {
    let mut w = learned();
    let attacker = "p2-guard";
    w.actors.get_mut(attacker).unwrap().room_id = ROOM;
    let origin = w.actors[GUARD].hall_position();
    step(&mut w, fold(0, "hall-step:1"), aim(0, attacker, GUARD));
    wait(&mut w);
    wait(&mut w);
    assert_eq!(w.actors[GUARD].hp, 84);
    assert_ne!(w.actors[GUARD].hall_position(), origin);
    assert_eq!(w.state("p2")["ink"]["last"]["impact"], json!(origin));
}

#[test]
fn only_supported_destinations_within_three_metres_are_exposed() {
    let mut w = learned();
    for _ in 0..60 {
        let a = &w.actors[GUARD];
        let from = a.hall_position();
        for l in w.landings(a) {
            assert_ne!(l.point, from);
            assert_eq!(from.z, l.point.z);
            assert!((l.point.x - from.x).pow(2) + (l.point.y - from.y).pow(2) <= 3_000_i64.pow(2));
            assert_ne!(crate::seasons::hall::walk::surface(l.point), "stair");
        }
        w.actors
            .get_mut(GUARD)
            .unwrap()
            .walk_to(crate::seasons::hall::walk::Landing::Upper);
    }
}

#[test]
fn recovery_after_arrival_lasts_one_full_tick_before_ink() {
    let mut w = learned();
    step(&mut w, fold(0, "hall-step:1"), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    let energy = w.teams["p1"].ink.energy;
    step(&mut w, cast(3), Outcome::default());
    assert_eq!(w.teams["p1"].ink.energy, energy);
    assert!(!w.teams["p1"].ink.casting());
    step(&mut w, cast(4), Outcome::default());
    assert!(w.teams["p1"].ink.casting());
}

#[test]
fn blink_and_ink_do_not_reset_each_others_cooldown() {
    let mut w = learned();
    step(&mut w, fold(0, "hall-step:1"), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    step(&mut w, fold(3, "hall-step:0"), Outcome::default());
    assert!(!w.teams["p1"].ink.casting());
    step(&mut w, cast(4), Outcome::default());
    assert!(w.teams["p1"].ink.casting());
    assert_eq!(w.blink_view("p1")["readyTick"], 9);
    assert_eq!(w.teams["p1"].ink.ready, 5 + INK.cooldown_ticks);
}
