use super::*;
use crate::seasons::hall::walk::Landing;
mod volley;

const HALL: Hex = Hex(5, 0);
const ARCHER: &str = "p1-guard";

fn arrange(y: i64) -> World {
    let mut w = folding::learned();
    w.configure_pve(true, false);
    w.bolts = Some(Default::default());
    let guard = w.actors.get_mut(ARCHER).unwrap();
    guard.room_id = HALL;
    for _ in 0..48 {
        guard.walk_to(Landing::Bridge);
    }
    w.resource_pve.as_mut().unwrap().harvested(0, HALL, 10);
    for _ in 0..3 {
        wait(&mut w);
    }
    let mut data = json!(w);
    data["resource_pve"]["guard"]["hallPosition"] = json!({"x":19200,"y":y,"z":0});
    serde_json::from_value(data).unwrap()
}

fn fire(w: &mut World) {
    let target = w.guards().next().unwrap().id.clone();
    let mut shot = folding::fold(w.tick, &target);
    shot.intents[0].action = serde_json::from_value(json!({
        "type":"cast","skillId":"folio-bolt","targetId":target
    }))
    .unwrap();
    step(w, shot, Outcome::default());
}

fn health(w: &World) -> u32 {
    w.guards().next().map_or(0, |g| g.hp)
}

#[test]
fn shared_sight_does_not_give_the_arrow_a_path_through_a_bridge() {
    let mut w = arrange(15000);
    assert_eq!(w.bolt_view("p1").unwrap()["targets"], json!([]));
    w.actors.get_mut("p1-scout").unwrap().room_id = HALL;
    assert_eq!(w.bolt_view("p1").unwrap()["targets"][0]["y"], 15000);
    fire(&mut w);
    for _ in 0..3 {
        wait(&mut w);
    }
    let result = &w.bolt_receipts("p1", 7)[0];
    assert_eq!(result["phase"], "miss");
    assert_eq!(result["reason"], "cover");
    assert_eq!(result["impactSurface"], "bridge");
    // The spotter has drawn the guard closer while the caster winds up.
    assert_eq!(result["impact"], json!({"x":17518,"y":15294,"z":5000}));
    assert_eq!(health(&w), 80);
    wait(&mut w);
    assert!(w.bolt_receipts("p1", 8).is_empty());
}

#[test]
fn stationary_guard_directly_below_the_bridge_is_covered() {
    let mut w = arrange(15000);
    w.actors.get_mut("p1-scout").unwrap().room_id = HALL;
    let mut save = json!(w);
    save["resource_pve"]["mobile"] = json!(false);
    let mut w: World = serde_json::from_value(save).unwrap();
    fire(&mut w);
    for _ in 0..3 {
        wait(&mut w);
    }
    let result = &w.bolt_receipts("p1", 7)[0];
    assert_eq!(result["impact"], json!({"x":17976,"y":15408,"z":5000}));
    assert_eq!(health(&w), 80);
}

#[test]
fn the_season_must_include_the_last_possible_flight_segment() {
    for (start, accepted) in [(596, true), (597, false)] {
        let mut w = arrange(18000);
        w.tick = start - 1;
        fire(&mut w);
        assert_eq!(w.teams["p1"].ink.casting(), accepted);
        assert_eq!(w.teams["p1"].ink.energy, if accepted { 1 } else { 3 });
    }
}

#[test]
fn second_segment_keeps_its_bearing_after_a_dodge() {
    let mut w = arrange(18000);
    fire(&mut w);
    for _ in 0..3 {
        wait(&mut w);
    }
    let mut save = json!(w);
    save["resource_pve"]["guard"]["hallPosition"]["x"] = json!(18200);
    let mut reloaded: World = serde_json::from_value(save).unwrap();
    wait(&mut reloaded);
    assert_eq!(health(&reloaded), 80);
    let receipts = reloaded.bolt_receipts("p1", 8);
    assert_eq!(receipts[0]["phase"], "miss");
    assert_eq!(receipts[0]["reason"], "outside");
}

#[test]
fn through_the_well_two_segments_and_reload_after_each_phase() {
    let mut w = arrange(18000);
    assert_eq!(w.bolt_view("p1").unwrap()["targets"][0]["y"], 18000);
    fire(&mut w);
    assert!(w.teams["p1"].ink.casting());
    assert_eq!(w.teams["p1"].ink.bolt_ready, 16);
    let mut copy: World = serde_json::from_value(json!(w)).unwrap();
    for tick in 5..=8 {
        wait(&mut w);
        wait(&mut copy);
        assert_eq!(health(&w), if tick == 8 { 68 } else { 80 });
        assert_eq!(json!(w), json!(copy));
        copy = serde_json::from_value(json!(copy)).unwrap();
    }
    let events = |game: &World| {
        let timeline = game.timeline("p1", Default::default());
        timeline["frames"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|f| f["boltEvents"].as_array().into_iter().flatten().cloned())
            .collect::<Vec<_>>()
    };
    assert_eq!(events(&copy), events(&w));
    assert_eq!(events(&copy).len(), 3);
    let h = w.hall(HALL, "p1");
    let cues = h["casts"].as_array().unwrap();
    assert_eq!(cues.len(), 3);
    assert_eq!(cues[0]["phase"], "released");
    assert_eq!(cues[0]["damage"], 0);
    assert_eq!(cues[1]["phase"], "flight");
    assert_eq!(
        cues[1]["segment"]["to"],
        json!({"x":18634,"y":17246,"z":3171})
    );
    assert_eq!(cues[2]["phase"], "hit");
    assert_eq!(cues[2]["impact"], json!({"x":19127,"y":17904,"z":1800}));
    assert_eq!(cues[2]["damage"], 12);
    assert!(!h["casts"].to_string().contains("proof"));
    assert_eq!(w.bolt_receipts("p1", 8)[0]["skillSourceHash"], "proof");
    assert!(w.bolt_receipts("p2", 8).is_empty());
    assert!(w.spell_view(HALL, "p2").is_empty());
}
