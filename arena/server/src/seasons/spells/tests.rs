use super::*;
use crate::{
    script_worker::ScriptWorkers,
    seasons::{
        rules::{self, Outcome},
        schedule::Schedule,
        turn::Change,
        world::World,
    },
};
use skyscraper_arena_server::{PublishedScript, SourceProject};
use std::collections::BTreeMap;

const ROOM: Hex = Hex(2, -1);
const GUARD: &str = "p1-guard";
const FOE: &str = "p2-scout";
mod flight;
mod folding;
mod net;
mod timing;
mod worker;
fn world() -> World {
    let mut game = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    for (i, key) in ["a", "b"].iter().enumerate() {
        let owner = game.join(key.to_string());
        game.apply(Change::Publish(
            owner,
            Box::new(PublishedScript {
                project: SourceProject {
                    files: BTreeMap::new(),
                    entry: None,
                },
                bundle: json!({"sourceHash":format!("rule{i}"),"code":"test"}),
            }),
        ));
    }
    for id in [GUARD, FOE] {
        game.actors.get_mut(id).unwrap().room_id = ROOM;
    }
    game
}

fn step(w: &mut World, a: Outcome, b: Outcome) {
    w.advance(BTreeMap::from([("p1".into(), a), ("p2".into(), b)]));
}
fn wait(w: &mut World) {
    step(w, Outcome::default(), Outcome::default())
}

fn cast(tick: u64) -> Outcome {
    aim(tick, GUARD, FOE)
}

fn aim(tick: u64, actor: &str, target: &str) -> Outcome {
    Outcome{intents:vec![serde_json::from_value(json!({"actorId":actor,"priority":1,"type":"cast","skillId":"ink-strike","targetId":target})).unwrap()],
        chants:vec![serde_json::from_value(json!({"intentIndex":0,"actorId":actor,"targetId":target,"observedTick":tick,"skillSourceHash":"proof",
        "steps":[{"op":"observe"},{"op":"channel","from":0},{"op":"seal","from":1}]})).unwrap()],..Default::default()}
}

#[test]
fn interrupted_on_release_takes_energy_without_leaving_a_mark() {
    use crate::seasons::hall::walk::Landing;
    let mut w = world();
    for id in [GUARD, FOE, "p2-guard"] {
        let a = w.actors.get_mut(id).unwrap();
        a.room_id = ROOM;
        for _ in 0..48 {
            a.walk_to(Landing::Bridge);
        }
    }
    step(&mut w, cast(0), Outcome::default());
    wait(&mut w);
    let counter = Outcome {
        intents: vec![
            serde_json::from_value(
                json!({"actorId":"p2-guard","priority":2,"type":"attack","targetId":GUARD}),
            )
            .unwrap(),
        ],
        ..Default::default()
    };
    step(&mut w, Outcome::default(), counter);
    let cue = &w.hall(ROOM, "p1")["casts"][0];
    assert_eq!(cue["phase"], "interrupted");
    assert!(cue["impact"].is_null());
    assert_eq!(w.actors[GUARD].hp, 75);
    assert_eq!(w.actors[FOE].hp, 100);
    assert_eq!(w.state("p1")["ink"]["energy"], 2);
}

#[test]
fn leaving_range_breaks_the_cast_and_duplicate_intents_spend_once() {
    let mut w = world();
    let mut input = cast(0);
    input.intents.push(input.intents[0].clone());
    input.chants[0].intent_index = 1;
    step(&mut w, input, Outcome::default());
    w.actors.get_mut(FOE).unwrap().hall_step = Some(4);
    wait(&mut w);
    wait(&mut w);
    assert_eq!(w.state("p1")["ink"]["last"]["reason"], "outOfRange");
    assert_eq!(w.actors[FOE].hp, 100);
    assert_eq!(w.state("p1")["ink"]["energy"], 2);
}

#[test]
fn rejected_at_start_spends_nothing_and_a_hidden_caster_drops_out() {
    let mut w = world();
    step(&mut w, cast(7), Outcome::default());
    assert_eq!(w.state("p1")["ink"]["energy"], 3);
    assert_eq!(w.actors[GUARD].state, "blocked");
    assert_eq!(w.hall(ROOM, "p1")["casts"], json!([]));
    step(&mut w, cast(1), Outcome::default());
    wait(&mut w);
    wait(&mut w);
    assert_eq!(w.hall(ROOM, "p2")["casts"][0]["phase"], "released");
    w.actors.get_mut(GUARD).unwrap().room_id = Hex(3, 0);
    assert_eq!(w.hall(ROOM, "p2")["casts"], json!([]));
}

#[test]
fn release_survives_reload_and_uses_original_source() {
    let mut w = world();
    step(&mut w, cast(0), Outcome::default());
    assert_eq!(w.state("p1")["ink"]["energy"], 2);
    assert_eq!(w.hall(ROOM, "p1")["casts"][0]["phase"], "started");
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    wait(&mut w);
    assert_eq!(w.actors[FOE].hp, 100);
    wait(&mut w);
    assert_eq!(w.actors[FOE].hp, 84);
    assert_eq!(w.state("p1")["ink"]["last"]["skillSourceHash"], "proof");
    let cue = &w.hall(ROOM, "p2")["casts"][0];
    assert_eq!(cue["damage"], 16);
    assert_eq!(cue["impact"], json!(w.actors[FOE].hall_position()));
    assert!(!cue.to_string().contains("proof"));
    for _ in 0..6 {
        wait(&mut w);
    }
    assert_eq!(w.state("p1")["ink"]["energy"], 3);
    assert_eq!(w.actors[FOE].hp, 84);
}
