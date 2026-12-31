use super::*;
const OTHER: &str = "p2-guard";

#[test]
fn losing_contact_hides_the_reason_unless_a_teammate_keeps_sight() {
    use crate::seasons::hall::walk::Landing;
    for spotter in [false, true] {
        let mut w = world();
        step(&mut w, cast(0), Outcome::default());
        for id in [FOE, "p1-scout"]
            .into_iter()
            .take(if spotter { 2 } else { 1 })
        {
            let actor = w.actors.get_mut(id).unwrap();
            actor.room_id = ROOM;
            for _ in 0..60 {
                actor.walk_to(Landing::Bridge);
            }
        }
        wait(&mut w);
        wait(&mut w);
        let last = &w.state("p1")["ink"]["last"];
        assert_eq!(last["damage"], 0);
        assert_eq!(
            last["reason"],
            if spotter { "outOfRange" } else { "targetGone" }
        );
    }
}

fn duel() -> World {
    let mut w = world();
    w.actors.get_mut(OTHER).unwrap().room_id = ROOM;
    for id in [GUARD, OTHER] {
        w.actors.get_mut(id).unwrap().hp = 16;
    }
    w
}

#[test]
fn earlier_release_stops_a_downed_channel_in_the_same_frame() {
    let mut w = duel();
    step(&mut w, aim(0, GUARD, OTHER), Outcome::default());
    step(&mut w, Outcome::default(), aim(1, OTHER, GUARD));
    wait(&mut w);
    assert_eq!(w.actors[OTHER].hp, 0);
    assert_eq!(w.state("p2")["ink"]["releaseTick"], Value::Null);
    let receipt = w.state("p2")["ink"]["last"].clone();
    assert_eq!(receipt["reason"], "actorDowned");
    assert_eq!(receipt["tick"], 3);
    let frames = w.timeline("p2", Default::default());
    assert_eq!(frames["frames"][2]["spell"], receipt);
    let cues = w.hall(ROOM, "p2");
    assert!(
        cues["casts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["source"] == OTHER && e["phase"] == "interrupted")
    );
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    wait(&mut w);
    assert_eq!(w.actors[GUARD].hp, 16);
    assert_eq!(w.state("p2")["ink"]["last"], receipt);
}

#[test]
fn simultaneous_lethal_spells_both_land() {
    let mut w = duel();
    step(&mut w, aim(0, GUARD, OTHER), aim(0, OTHER, GUARD));
    wait(&mut w);
    wait(&mut w);
    for (actor, team) in [(GUARD, "p1"), (OTHER, "p2")] {
        assert_eq!(w.actors[actor].hp, 0);
        assert_eq!(w.state(team)["ink"]["last"]["damage"], 16);
    }
}

#[test]
fn the_last_legal_cast_lands_on_the_bell() {
    for t in 597..600 {
        let mut w = world();
        w.tick = t;
        step(&mut w, cast(t), Outcome::default());
        wait(&mut w);
        wait(&mut w);
        assert_eq!(w.tick, 600);
        let ink = &w.state("p1")["ink"];
        assert_eq!(ink["releaseTick"], Value::Null);
        if t == 597 {
            assert_eq!(ink["last"]["tick"], 600);
            assert_eq!(w.actors[FOE].hp, 84);
        } else {
            assert_eq!(ink["energy"], 3);
            assert_eq!(w.actors[FOE].hp, 100);
            let frames = w.timeline("p1", Default::default());
            assert!(
                frames["frames"][0]["actors"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|a| a["blockedReason"] == "seasonEnding")
            );
        }
    }
}
