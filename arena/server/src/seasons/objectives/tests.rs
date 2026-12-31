use super::super::{
    disk::{Disk, Game},
    hex::Hex,
    schedule::Schedule,
    world::World,
};
use super::*;
use std::fs;

fn arena(tick: u64) -> World {
    let mut w = World::new(Schedule::new("test", 16).unwrap().current(0), tick);
    w.join("first".into());
    w
}

fn hold(w: &mut World, room: Hex) {
    let site = w.sites.entry(room).or_default();
    site.owner = Some("p1".into());
    site.tower = 100;
}

#[test]
fn actual_delivery_not_loading_or_a_second_actor_awards_once() {
    let mut w = arena(0);
    for _ in 0..3 {
        w.advance(Default::default());
    }
    assert!(w.actors["p1-gatherer"].cargo > 0);
    assert_eq!(w.state("p1")["objectives"][0]["progress"], 0);
    for _ in 0..7 {
        w.advance(Default::default());
    }
    let card = w.report_for("p1");
    let goal = &card["objectives"][0];
    assert_eq!(goal["state"], "completed");
    assert_eq!(goal["progress"], 1);
    assert!(card["report"]["delivered"].as_u64().unwrap() >= 20);
    assert_eq!(card["breakdown"]["objective"], 5);
    let events = card["scoreLedger"]["events"].as_array().unwrap();
    let rewards: Vec<_> = events
        .iter()
        .filter(|e| e["source"] == "objective")
        .collect();
    assert_eq!(rewards.len(), 1);
    assert_eq!(rewards[0]["eventId"], goal["rewardEventId"]);
    assert_eq!(rewards[0]["tick"], goal["completedAtTick"]);
    assert_eq!(rewards[0]["objectiveId"], "delivery");
    assert_eq!(card["objectives"], w.state("p1")["objectives"]);
    assert_eq!(card["objectives"][1]["state"], "available");
    assert!(w.summary().get("objectiveRules").is_none());
}

#[test]
fn shelf_and_core_use_only_their_own_paid_share_on_the_final_decision_tick() {
    for (tick, index, phase, id, required, bonus) in [
        (399, 1, "expansion", "shelf", 10, 10),
        (599, 2, "conflict", "core", 50, 15),
    ] {
        let mut w = arena(tick);
        hold(&mut w, Hex(4, 1));
        hold(&mut w, Hex(0, 0));
        w.advance(Default::default());
        let card = w.report_for("p1");
        let goal = &card["objectives"][index];
        assert_eq!(goal["state"], "completed");
        assert_eq!(goal["progress"], required);
        assert_eq!(goal["expiresAtTick"], tick + 1);
        assert_eq!(goal["completedAtTick"], tick);
        assert_eq!(goal["rewardEventId"], "test-0:p1:2");
        let ledger = &card["scoreLedger"];
        assert_eq!(ledger["byPhase"][phase]["catalog"], 60);
        assert_eq!(ledger["byPhase"][phase]["objective"], bonus);
        assert_eq!(
            ledger["events"][0]["catalogSplit"],
            json!({"shelf":10,"core":50})
        );
        assert_eq!(ledger["events"][1]["objectiveId"], id);
        assert_eq!(card["report"]["controlScore"], 60);
        assert_eq!(card["score"], 60 + bonus);
        assert_eq!(card["closedPhases"][0]["score"], card["score"]);
        assert_eq!(card["objectives"], w.state("p1")["objectives"]);
        if tick == 599 {
            w.advance(Default::default());
            assert_eq!(w.report_for("p1"), card);
        }
    }
}

#[test]
fn incomplete_progress_expires_no_backfill_or_substitution_by_other_rooms() {
    let mut w = arena(399);
    w.season
        .objective_rules
        .as_mut()
        .unwrap()
        .expansion
        .progress_required = NonZeroU32::new(20).unwrap();
    hold(&mut w, Hex(4, 1));
    hold(&mut w, Hex(0, 0));
    w.advance(Default::default());
    let card = w.report_for("p1");
    let shelf = &card["objectives"][1];
    assert_eq!(shelf["progress"], 10);
    assert_eq!(shelf["state"], "expired");
    assert!(shelf["rewardEventId"].is_null());
    assert_eq!(card["breakdown"]["objective"], 0);
    w.join("late".into());
    assert_eq!(w.state("p2")["objectives"][1]["state"], "expired");
    assert_eq!(w.state("p2")["objectives"][1]["progress"], 0);
    w.sites.remove(&Hex(0, 0));
    for i in 2..=6 {
        hold(&mut w, Hex(i * 4, 1));
    }
    w.tick = 410;
    w.accrue();
    let now = w.state("p1");
    assert_eq!(now["objectives"][1], *shelf);
    assert_eq!(now["objectives"][2]["progress"], 0);
    assert_eq!(now["objectives"][2]["state"], "active");
}

#[test]
fn custom_terms_and_partial_progress_survive_restart_and_completion_outlives_the_tail() {
    let dir = std::env::temp_dir().join(format!("arena-goals-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut w = arena(209);
    let shelf = &mut w.season.objective_rules.as_mut().unwrap().expansion;
    shelf.progress_required = NonZeroU32::new(20).unwrap();
    shelf.score_value = NonZeroU32::new(7).unwrap();
    hold(&mut w, Hex(4, 1));
    w.advance(Default::default());
    assert_eq!(w.state("p1")["objectives"][1]["progress"], 10);
    disk.save(&Game::from_world(w)).unwrap();
    let mut game = disk.load("test-0").unwrap();
    for _ in 0..10 {
        game.world.advance(Default::default());
    }
    let done = game.world.report_for("p1")["objectives"][1].clone();
    assert_eq!(done["completedAtTick"], 219);
    assert_eq!(done["scoreValue"], 7);
    assert_eq!(done["progressRequired"], 20);
    disk.save(&game).unwrap();
    let mut game = disk.load("test-0").unwrap();
    while game.world.tick < 600 {
        game.world.advance(Default::default());
    }
    disk.save(&game).unwrap();
    let card = disk.results("test-0").unwrap().personal("first").unwrap();
    assert_eq!(card["objectives"][1], done);
    assert_eq!(card["scoreLedger"]["byPhase"]["expansion"]["objective"], 7);
    assert_eq!(card["breakdown"]["objective"], 7);
    assert!(
        card["scoreLedger"]["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|event| event["eventId"] != done["rewardEventId"])
    );
    assert_eq!(card["objectives"][2]["state"], "expired");
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn old_season_and_late_join_keep_pre_objective_scoring() {
    let mut snapshot = json!(arena(0));
    snapshot["season"]
        .as_object_mut()
        .unwrap()
        .remove("objectiveRules");
    snapshot["teams"]["p1"]
        .as_object_mut()
        .unwrap()
        .remove("objectives");
    for points in snapshot["teams"]["p1"]["ledger"]["phases"]
        .as_array_mut()
        .unwrap()
    {
        points.as_object_mut().unwrap().remove("objective");
    }
    let mut w: World = serde_json::from_value(snapshot).unwrap();
    w.join("late".into());
    for _ in 0..8 {
        w.advance(Default::default());
    }
    for id in ["p1", "p2"] {
        let card = w.report_for(id);
        assert_eq!(card["objectives"], json!([]));
        assert!(w.teams[id].current_objective(&w.season, w.tick).is_null());
        assert_eq!(card["breakdown"]["objective"], 0);
        assert_eq!(card["score"], card["report"]["delivered"]);
        assert!(card["score"].as_u64().unwrap() > 0);
    }
}
