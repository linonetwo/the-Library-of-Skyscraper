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
    assert!(!field["id"].as_str().unwrap().contains(GUARD));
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
fn stair_corner_in_the_same_triangle_is_still_unreachable() {
    let mut w = folding::learned();
    w.configure_pve(true, false);
    let room = Hex(5, 0);
    let actor = w.actors.get_mut(GUARD).unwrap();
    actor.room_id = room;
    actor.hall_step = Some(5);
    w.resource_pve.as_mut().unwrap().harvested(0, room, 10);
    step(&mut w, weave("net:11"), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    let mut visitor = w.guards().next().unwrap().clone();
    visitor.pve_position = Some(Point {
        x: 6048,
        y: 13904,
        z: 0,
    });
    assert_eq!(w.pve_speed(&visitor), 650);
    visitor.pve_position = Some(Point {
        x: 5990,
        y: 14010,
        z: 0,
    });
    assert_eq!(w.pve_speed(&visitor), 1000);
}

#[test]
fn ordinary_games_keep_their_original_book() {
    let mut w = folding::learned();
    assert!(w.state("p1").get("slowNet").is_none());
    assert!(w.net_view("p1")["anchors"].as_array().unwrap().is_empty());
    let energy = w.teams["p1"].ink.energy;
    step(&mut w, weave("net:0"), Outcome::default());
    assert_eq!(w.teams["p1"].ink.energy, energy);
    assert!(!w.teams["p1"].ink.casting());
}

#[test]
fn both_rays_and_edges_stop_at_the_bridge_corner() {
    use skyscraper_arena_server::atrium::{Channel, trace};
    let mut w = folding::learned();
    w.configure_pve(true, false);
    assert_eq!(w.state("p2")["slowNet"]["known"], false);
    w.actors.get_mut(GUARD).unwrap().hall_step = Some(24);
    step(&mut w, weave("net:1"), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    let net = &w.visible_nets(ROOM, "p1")[0];
    assert_eq!(net["center"], json!({"x":10144,"y":15600,"z":5000}));
    let rim: Vec<Point> = serde_json::from_value(net["polygon"].clone()).unwrap();
    for (&a, &b) in rim.iter().zip(rim.iter().cycle().skip(1)) {
        assert_eq!(trace(a, b, Channel::Walk), Ok(()), "{a:?} to {b:?}");
    }
}

#[test]
fn overlapping_nets_use_one_speed_only_on_the_connected_storey() {
    let mut w = folding::learned();
    w.configure_pve(true, false);
    let room = Hex(5, 0);
    w.actors.get_mut(GUARD).unwrap().room_id = room;
    w.resource_pve.as_mut().unwrap().harvested(0, room, 10);
    step(&mut w, weave("net:1"), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    let mut save = json!(w);
    let mut second = save["nets"][0].clone();
    second["id"] = json!("1:p2-guard");
    second["start"] = json!(2);
    save["nets"].as_array_mut().unwrap().push(second);
    let w: World = serde_json::from_value(save).unwrap();
    let mut visitor = w.guards().next().unwrap().clone();
    assert_eq!(w.pve_speed(&visitor), 650);
    let center = visitor.hall_position();
    for (dx, dz, speed) in [
        (0, skyscraper_arena_server::atrium::STOREY, 1000),
        (2200, 0, 1000),
        (0, 0, 650),
    ] {
        visitor.pve_position = Some(Point {
            x: center.x + dx,
            y: center.y,
            z: center.z + dz,
        });
        assert_eq!(w.pve_speed(&visitor), speed);
    }
}
