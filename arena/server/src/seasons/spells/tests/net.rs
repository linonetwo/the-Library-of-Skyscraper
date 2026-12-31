use super::*;

fn weave(target: &str) -> Outcome {
    let mut out = folding::fold(0, target);
    out.intents[0].action = serde_json::from_value(json!({
        "type":"cast","skillId":"slow-net","targetId":target
    }))
    .unwrap();
    out
}

#[test]
fn field_survives_restart_and_slows_only_visiting_pve_for_six_turns() {
    let mut w = folding::learned();
    w.configure_pve(true, false);
    let room = Hex(5, 0);
    w.actors.get_mut(GUARD).unwrap().room_id = room;
    w.resource_pve.as_mut().unwrap().harvested(0, room, 10);
    assert_eq!(w.net_view("p1")["known"], true);
    assert_eq!(w.net_view("p2")["known"], false);
    let old = w.actors[GUARD].hall_position();
    step(&mut w, weave("net:1"), Outcome::default());
    assert_eq!(w.teams["p1"].ink.energy, 1);
    wait(&mut w);
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    wait(&mut w);
    assert_eq!(w.tick, 3);
    assert_eq!(w.state("p1")["ink"]["last"]["phase"], "released");
    assert_eq!(w.state("p1")["ink"]["last"]["skillId"], "slow-net");
    assert_eq!(w.actors[GUARD].hall_position(), old);
    let field = &w.hall(room, "p1")["nets"][0];
    assert_eq!(field["startTick"], 3);
    assert_eq!(field["untilTick"], 9);
    let npc = w.guards().next().unwrap();
    assert_eq!(field["affected"][0], npc.id);
    assert_eq!(w.pve_speed(npc), 650);
    let next = w.pve_next_position(npc, &w.actors[GUARD]);
    let from = npc.hall_position();
    let distance = ((next.x - from.x).pow(2) + (next.y - from.y).pow(2)).isqrt();
    assert!((648..=650).contains(&distance));
    assert_eq!(w.pve_speed(&w.actors[GUARD]), 1000);
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    assert_eq!(w.net_view("p1")["readyTick"], 13);
    assert!(w.visible_nets(ROOM, "p1").is_empty());
    while w.tick < 9 {
        wait(&mut w);
    }
    assert!(w.visible_nets(room, "p1").is_empty());
}

#[test]
fn ordinary_games_keep_their_original_book() {
    let mut w = folding::learned();
    assert!(w.net_view("p1")["anchors"].as_array().unwrap().is_empty());
    let energy = w.teams["p1"].ink.energy;
    step(&mut w, weave("net:0"), Outcome::default());
    assert_eq!(w.teams["p1"].ink.energy, energy);
    assert!(!w.teams["p1"].ink.casting());
}
