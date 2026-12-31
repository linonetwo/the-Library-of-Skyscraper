use super::super::{
    disk::{Disk, Game},
    schedule::Schedule,
    world::World,
};
use super::*;
use std::fs;

fn arena(tick: u64) -> World {
    let mut season = Schedule::new("test", 256).unwrap().current(0);
    season.id = "test-7-0".into();
    let mut world = World::new(season, tick);
    world.join("private-ticket".into());
    world
}

fn held(w: &mut World, room: Hex) {
    let site = w.sites.entry(room).or_default();
    site.owner = Some("p1".into());
    site.tower = 100;
}

fn sum(points: &Value) -> u64 {
    points
        .as_object()
        .unwrap()
        .values()
        .map(|n| n.as_u64().unwrap())
        .sum()
}

#[test]
fn income_is_bounded_by_team_and_source_not_number_of_rooms() {
    let mut w = arena(0);
    for i in 1..=512 {
        held(&mut w, Hex(i * 4, 1));
        held(&mut w, Hex(i * 4 + 1, 0));
    }
    for tick in (10..=100).step_by(10) {
        w.tick = tick;
        w.accrue();
    }
    let ledger = &w.teams["p1"].ledger;
    assert_eq!(ledger.events.len(), TAIL);
    assert_eq!(ledger.dropped, 4);
    assert!(ledger.recent().all(|(_, e)| e.entity.is_none()));
    assert_eq!(ledger.totals().catalog, 512 * 10 * 10);
    assert_eq!(ledger.totals().control, 512 * 5 * 10);
    assert!(serde_json::to_vec(ledger).unwrap().len() < 2048);
}

#[test]
fn legacy_checkpoint_is_a_baseline_not_a_fabricated_phase_or_event() {
    let dir = std::env::temp_dir().join(format!("legacy-score-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut old = json!(Game::from_world(arena(205)));
    old["world"]["season"]
        .as_object_mut()
        .unwrap()
        .remove("objectiveRules");
    let team = &mut old["world"]["teams"]["p1"];
    team.as_object_mut().unwrap().remove("ledger");
    team["player"]["score"] = json!(48);
    team["report"] = json!({"controlScore":31,"delivered":7,"captures":2,"defeats":2});
    fs::write(dir.join("test-7-0.json"), serde_json::to_vec(&old).unwrap()).unwrap();
    let mut game = disk.load("test-7-0").unwrap();
    let before = game.world.report_for("p1");
    assert_eq!(before["scoreLedger"]["trackedFromTick"], 205);
    assert_eq!(before["scoreLedger"]["priorScore"], 48);
    assert_eq!(before["scoreLedger"]["events"], json!([]));
    game.world.actors.get_mut("p1-gatherer").unwrap().cargo = 3;
    game.world.advance(Default::default());
    disk.save(&game).unwrap();
    let card = disk.load("test-7-0").unwrap().world.report_for("p1");
    assert_eq!(
        card["breakdown"],
        json!({"deliveries":10,"combat":10,"control":31,"objective":0})
    );
    assert_eq!(card["score"], 51);
    let ledger = &card["scoreLedger"];
    assert_eq!(ledger["priorScore"], 48);
    assert_eq!(sum(&ledger["byPhase"]["opening"]), 0);
    assert_eq!(sum(&ledger["byPhase"]["expansion"]), 3);
    assert_eq!(ledger["events"][0]["eventId"], "test-7-0:p1:1");
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn repairing_a_pre_ledger_final_snapshot_keeps_its_score_without_replaying() {
    let dir = std::env::temp_dir().join(format!("legacy-repair-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut old = json!(Game::from_world(arena(600)));
    old["world"]["season"]
        .as_object_mut()
        .unwrap()
        .remove("objectiveRules");
    let team = &mut old["world"]["teams"]["p1"];
    team.as_object_mut().unwrap().remove("ledger");
    team["player"]["score"] = json!(15);
    team["report"]["delivered"] = json!(10);
    team["report"]["defeats"] = json!(1);
    disk.store("test-7-0", &serde_json::to_vec(&old).unwrap())
        .unwrap();
    fs::write(dir.join("test-7-0.results"), b"{").unwrap();
    fs::write(dir.join("test-7-0.log"), b"unfinished").unwrap();
    let card = disk
        .results("test-7-0")
        .unwrap()
        .personal("private-ticket")
        .unwrap();
    assert_eq!(card["breakdown"]["combat"], 5);
    assert_eq!(card["objectives"], json!([]));
    assert_eq!(sum(&card["breakdown"]), 15);
    assert_eq!(card["scoreLedger"]["priorScore"], 15);
    assert_eq!(card["scoreLedger"]["trackedFromTick"], 600);
    assert_eq!(card["scoreLedger"]["events"], json!([]));
    assert_eq!(fs::read(dir.join("test-7-0.log")).unwrap(), b"unfinished");
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn full_season_eviction_restart_and_seal_keep_the_same_points_and_ids() {
    let dir = std::env::temp_dir().join(format!("full-score-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut game = Game::from_world(arena(0));
    for i in 1..=600 {
        game.world.advance(Default::default());
        if i == 301 {
            let before = game.world.report_for("p1");
            disk.save(&game).unwrap();
            game = disk.load("test-7-0").unwrap();
            assert_eq!(game.world.report_for("p1"), before);
        }
    }
    let card = game.world.report_for("p1");
    let ledger = &card["scoreLedger"];
    let dropped = ledger["droppedEvents"].as_u64().unwrap();
    assert!(dropped > 0);
    let tail = ledger["events"].as_array().unwrap();
    assert_eq!(tail.len(), TAIL);
    for (i, event) in tail.iter().enumerate() {
        assert_eq!(
            event["eventId"],
            format!("test-7-0:p1:{}", dropped + i as u64 + 1)
        );
    }
    let mut running = 0;
    for split in card["closedPhases"].as_array().unwrap() {
        running += sum(&ledger["byPhase"][split["phase"].as_str().unwrap()]);
        assert_eq!(split["score"], running);
    }
    assert_eq!(sum(&ledger["bySource"]), running);
    assert_eq!(sum(&card["breakdown"]), running);
    assert_eq!(card["score"], running);
    disk.save(&game).unwrap();
    let sealed = disk.results("test-7-0").unwrap();
    assert_eq!(sealed.personal("private-ticket").unwrap(), card);
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn final_turn_of_each_phase_keeps_combat_delivery_and_income_together() {
    for (tick, phase) in [(199, "opening"), (399, "expansion"), (599, "conflict")] {
        let mut w = arena(tick);
        // A running pre-objective season keeps the original four awards.
        w.season.objective_rules = None;
        w.join("other-ticket".into());
        held(&mut w, Hex(5, 0));
        held(&mut w, Hex(4, 1));
        w.actors.get_mut("p1-gatherer").unwrap().cargo = 4;
        w.actors.get_mut("p1-guard").unwrap().room_id = Hex(2, -1);
        let victim = w.actors.get_mut("p2-scout").unwrap();
        victim.room_id = Hex(2, -1);
        victim.hp = 10;
        w.advance(Default::default());
        let card = w.report_for("p1");
        let ledger = &card["scoreLedger"];
        assert_eq!(card["score"], 24);
        assert_eq!(card["standings"][0]["score"], 24);
        assert_eq!(
            card["breakdown"],
            json!({"deliveries":4,"combat":5,"control":15,"objective":0})
        );
        assert_eq!(card["closedPhases"][0]["throughTick"], tick + 1);
        assert_eq!(card["closedPhases"][0]["score"], 24);
        assert_eq!(
            ledger["bySource"],
            json!({"resource_efficiency":4,"combat":5,"control":5,"catalog":10,"objective":0})
        );
        assert_eq!(ledger["byPhase"][phase], ledger["bySource"]);
        let events = ledger["events"].as_array().unwrap();
        assert_eq!(events.len(), 4);
        for (i, event) in events.iter().enumerate() {
            assert_eq!(event["eventId"], format!("test-7-0:p1:{}", i + 1));
            assert_eq!(event["playerId"], "p1");
            assert_eq!(event["tick"], tick);
            assert_eq!(event["phase"], phase);
            assert_eq!(
                event["amount"],
                ledger["bySource"][event["source"].as_str().unwrap()]
            );
        }
        assert_eq!(events[0]["entityId"], "p2-scout");
        assert_eq!(events[1]["entityId"], "p1-gatherer");
        assert_eq!(events[2]["entityId"], "pcg:5:0");
        assert_eq!(events[3]["entityId"], "pcg:4:1");
        assert_eq!(w.report_for("p2")["scoreLedger"]["events"], json!([]));
        assert!(!w.state("p1").to_string().contains("scoreLedger"));
        assert!(!card.to_string().contains("private-ticket"));
        if tick == 599 {
            w.advance(Default::default());
            assert_eq!(w.report_for("p1"), card);
        }
    }
}
