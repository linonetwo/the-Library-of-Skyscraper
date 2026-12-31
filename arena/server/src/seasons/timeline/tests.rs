use super::super::{
    disk::{Disk, Game},
    economy::{Study, Tech},
    hex::Hex,
    rules::Outcome,
    schedule::Schedule,
    turn::Change,
    world::{Plan, World},
};
use super::*;
use skyscraper_arena_server::{PublishedScript, SourceProject};
use std::collections::BTreeMap;

mod facilities;

fn arena(tick: u64) -> World {
    let mut world = World::new(Schedule::new("test", 16).unwrap().current(0), tick);
    world.join("private-ticket".into());
    world
}

fn publish(w: &mut World, owner: &str, hash: &str) {
    w.apply(Change::Publish(
        owner.into(),
        Box::new(PublishedScript {
            project: SourceProject {
                entry: None,
                files: BTreeMap::from([("main.ts".into(), "private-source".into())]),
            },
            bundle: json!({"sourceHash":hash, "code":"private-code"}),
        }),
    ));
}

fn decision(intents: Value) -> Outcome {
    Outcome {
        intents: serde_json::from_value(intents).unwrap(),
        memory: Some(json!({"private-memory":1}).as_object().unwrap().clone()),
        ..Outcome::default()
    }
}

fn latest(w: &World, owner: &str) -> Value {
    w.timeline(owner, Page::default())["frames"]
        .as_array()
        .unwrap()
        .last()
        .unwrap()
        .clone()
}

#[test]
fn receipt_distinguishes_misses_from_attacks_and_reuses_study_failure() {
    let mut w = arena(9);
    w.join("other".into());
    publish(&mut w, "p1", "v1");
    let shelf = Hex(4, 1);
    w.actors.get_mut("p1-scout").unwrap().room_id = shelf;
    w.actors.get_mut("p2-scout").unwrap().room_id = Hex(3, 0);
    w.sites.entry(shelf).or_default().owner = Some("p1".into());
    let mut own = decision(json!([
        {"actorId":"p1-gatherer","type":"deliver","priority":1},
        {"actorId":"p1-guard","type":"attack","targetId":"p2-scout","priority":1}
    ]));
    own.study = Some(Study {
        actor_id: "p1-scout".into(),
        room_id: shelf,
        tech: Tech::Logistics,
    });
    w.advance(BTreeMap::from([("p1".into(), own)]));
    let f = latest(&w, "p1");
    assert_eq!(f["actors"][0]["blockedReason"], "cargo");
    assert_eq!(
        f["actors"][0]["blockedReason"],
        w.state("p1")["economy"]["lastStudy"]["blockedReason"]
    );
    assert_eq!(f["actors"][1]["blockedReason"], "emptyCargo");
    assert_eq!(f["actors"][2]["blockedReason"], "outOfRange");
    assert_eq!(f["actors"][2]["after"]["state"], "attacking");
    assert_eq!(f["scoreDelta"], 10);
}

#[test]
fn live_checkpoint_keeps_latest_settlement_keeps_tail_and_pages_never_overlap() {
    let path = std::env::temp_dir().join(format!("arena-trace-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(path.clone()).unwrap();
    let mut game = Game::from_world(arena(500));
    let id = game.world.season.id.clone();
    for _ in 0..15 {
        game.world.advance(BTreeMap::new());
    }
    let live = game.world.timeline("p1", Page::default());
    assert_eq!(live["frames"].as_array().unwrap().len(), 12);
    assert_eq!(live["gaps"], json!([]));
    disk.save(&game).unwrap();
    let mut game = disk.load(&id).unwrap();
    let restored = game.world.timeline("p1", Page::default());
    assert_eq!(restored["frames"], json!([live["frames"][11]]));
    assert_eq!(restored["gaps"], json!([{"fromTick":500, "toTick":514}]));
    for _ in 0..90 {
        game.world.advance(BTreeMap::new());
    }
    assert_eq!(game.world.tick, 600);
    disk.save(&game).unwrap();
    let w = disk.load(&id).unwrap().world;
    assert_eq!(w.teams["p1"].timeline.frames.len(), RECENT);
    assert_eq!(latest(&w, "p1")["settled"], true);
    let mut before_tick = None;
    let mut all = vec![];
    loop {
        let page = w.timeline(
            "p1",
            Page {
                before_tick,
                limit: Some(9999),
            },
        );
        assert_eq!(page["gaps"], json!([{"fromTick":500, "toTick":536}]));
        let frames = page["frames"].as_array().unwrap();
        assert!(frames.len() <= MAX_PAGE);
        assert_eq!(
            frames,
            game.world.timeline(
                "p1",
                Page {
                    before_tick,
                    limit: Some(MAX_PAGE)
                }
            )["frames"]
                .as_array()
                .unwrap()
        );
        all.extend(frames.iter().rev().map(|f| f["tick"].as_u64().unwrap()));
        before_tick = page["nextBeforeTick"].as_u64();
        if before_tick.is_none() {
            break;
        }
    }
    assert_eq!(all, (536..600).rev().collect::<Vec<_>>());
    let empty = w.timeline(
        "p1",
        Page {
            before_tick: Some(536),
            limit: Some(0),
        },
    );
    assert_eq!(empty["frames"], json!([]));
    assert!(empty["nextBeforeTick"].is_null());
    drop(disk);
    std::fs::remove_dir_all(path).unwrap();
}

#[test]
fn pre_upgrade_unknown_start_and_missing_turns_are_not_fabricated() {
    let mut data = json!(arena(20));
    data["teams"]["p1"]
        .as_object_mut()
        .unwrap()
        .remove("timeline");
    let mut w: World = serde_json::from_value(data).unwrap();
    let empty = w.timeline("p1", Page::default());
    assert!(empty["joinedAtTick"].is_null());
    assert_eq!(empty["gaps"], json!([{"fromTick":null,"toTick":20}]));
    w.advance(BTreeMap::new());
    w.tick = 23;
    w.advance(BTreeMap::new());
    let page = w.timeline("p1", Page::default());
    assert_eq!(
        page["gaps"],
        json!([{"fromTick":null,"toTick":20},{"fromTick":21,"toTick":23}])
    );
    assert_eq!(page["frames"].as_array().unwrap().len(), 2);
}

#[test]
fn simultaneous_attacks_land_even_if_both_fall_but_study_is_cancelled() {
    let mut w = arena(0);
    w.join("other".into());
    for (owner, hash) in [("p1", "red"), ("p2", "blue")] {
        publish(&mut w, owner, hash);
    }
    let shelf = Hex(4, 1);
    for id in ["p1-guard", "p2-guard", "p1-scout", "p2-scout"] {
        let a = w.actors.get_mut(id).unwrap();
        a.hp = 15;
        a.room_id = shelf;
        a.cargo = 5;
    }
    let mut own = decision(json!([
        {"actorId":"p1-guard","type":"attack","targetId":"p2-guard","priority":1}
    ]));
    own.study = Some(Study {
        actor_id: "p1-scout".into(),
        room_id: shelf,
        tech: Tech::Catalog,
    });
    let other = decision(json!([
        {"actorId":"p2-guard","type":"attack","targetId":"p1-guard","priority":1},
        {"actorId":"p2-scout","type":"attack","targetId":"p1-scout","priority":1}
    ]));
    w.advance(BTreeMap::from([("p1".into(), own), ("p2".into(), other)]));
    let f = latest(&w, "p1");
    let scout = &f["actors"][0];
    assert_eq!(scout["intent"]["type"], "study");
    assert_eq!(scout["before"]["hp"], 15);
    assert_eq!(scout["hpAfterCombat"], 0);
    assert_eq!(scout["after"]["cargo"], 0);
    assert_eq!(scout["blockedReason"], "downedInCombat");
    assert!(w.state("p1")["economy"]["lastStudy"].is_null());
    for owner in ["p1", "p2"] {
        let frame = latest(&w, owner);
        let guard = &frame["actors"][2];
        assert_eq!(guard["intent"]["type"], "attack");
        assert!(guard["blockedReason"].is_null());
        assert_eq!(guard["after"]["hp"], 0);
        assert_eq!(guard["after"]["reviveAt"], 8);
    }
    assert_eq!(f["scoreDelta"], 5);
    assert_eq!(latest(&w, "p2")["scoreDelta"], 10);
}

#[test]
fn chosen_priority_version_block_and_score_belong_to_that_turn_only() {
    let mut w = arena(8);
    w.join("other-ticket".into());
    publish(&mut w, "p1", "v1");
    publish(&mut w, "p2", "other-hash");
    w.actors.get_mut("p1-gatherer").unwrap().cargo = 5;
    let own = decision(json!([
        {"actorId":"p1-gatherer","type":"gather","priority":3},
        {"actorId":"p1-gatherer","type":"deliver","priority":3},
        {"actorId":"p1-gatherer","type":"move","roomId":"pcg:4:1","priority":1},
        {"actorId":"p1-guard","type":"build","roomId":"pcg:4:1","kind":"tower","priority":2},
        {"actorId":"p1-scout","type":"move","roomId":"pcg:4:1","priority":4}
    ]));
    let other = Outcome {
        error: Some("other-failure".into()),
        ..Outcome::default()
    };
    w.advance(BTreeMap::from([("p1".into(), own), ("p2".into(), other)]));
    publish(&mut w, "p1", "v2");
    w.advance(BTreeMap::from([(
        "p1".into(),
        Outcome {
            error: Some("runner timeout".into()),
            ..Outcome::default()
        },
    )]));
    w.apply(Change::Strategy("p1".into(), Plan::default()));
    w.advance(BTreeMap::new());

    let page = w.timeline("p1", Page::default());
    let frames = &page["frames"];
    let first = &frames[0];
    assert_eq!(first["tick"], 8);
    assert_eq!(
        first["source"],
        json!({"kind":"script","sourceHash":"v1","publishedAtTick":8})
    );
    assert_eq!(first["actors"][0]["before"]["roomId"], "pcg:4:0");
    assert_eq!(first["actors"][0]["after"]["roomId"], "pcg:4:1");
    let delivery = &first["actors"][1];
    assert_eq!(delivery["intent"], json!({"type":"deliver"}));
    assert_eq!(delivery["priority"], 3.0);
    assert_eq!(delivery["before"]["cargo"], 5);
    assert_eq!(delivery["after"]["cargo"], 0);
    assert_eq!(first["scoreBefore"], 0);
    // The first delivery and its once-only opening reward both settle this turn.
    assert_eq!(first["scoreAfter"], 10);
    assert_eq!(first["scoreDelta"], 10);
    assert_eq!(first["actors"][2]["blockedReason"], "notAtTarget");
    assert_eq!(first["actors"][2]["intent"]["roomId"], "pcg:4:1");
    assert_eq!(frames[1]["source"]["sourceHash"], "v2");
    assert_eq!(frames[1]["failure"], "runner timeout");
    assert_eq!(frames[1]["actors"][0]["intent"]["type"], "wait");
    assert_eq!(frames[2]["source"]["plan"]["preset"], "gather");
    assert!(frames[2]["failure"].is_null());
    assert!(w.state("p1").get("frames").is_none());
    for secret in ["private-", "other-", "p2-", "sourceMap", "bundle"] {
        assert!(!page.to_string().contains(secret));
    }
}
