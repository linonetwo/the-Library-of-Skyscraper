use super::super::{schedule::Schedule, world::Preset};
use super::*;
use serde_json::json;
use skyscraper_arena_server::{PublishedScript, SourceProject, script_state::MAX_MEMORY_BYTES};
use std::time::Duration;
mod health;
mod plans;

fn world() -> World {
    World::new(Schedule::new("test", 16).unwrap().current(0), 0)
}

fn publish(world: &mut World, bundle: Value) -> String {
    let owner = world.join(format!("ticket-{}", world.teams.len()));
    world.teams.get_mut(&owner).unwrap().program = Some(Program {
        script: PublishedScript {
            project: SourceProject {
                files: BTreeMap::new(),
                entry: None,
            },
            bundle,
        },
        published: world.tick,
        last_error: None,
        memory: Map::new(),
    });
    owner
}

fn job(world: &World) -> Job<'_> {
    let team = &world.teams["p1"];
    Job {
        owner: "p1",
        team,
        program: team.program.as_ref().unwrap(),
    }
}

#[test]
fn resource_guard_is_not_a_team_or_a_guessable_hidden_target() {
    use crate::seasons::{hall::walk::Landing, hex::Hex};
    let mut w = world();
    w.configure_pve(true, false);
    publish(&mut w, json!({}));
    let room = Hex(5, 0);
    w.teams.get_mut("p1").unwrap().player.plan.target = Some(room);
    for _ in 0..4 {
        w.advance(Default::default());
    }
    let id = w.guards().next().unwrap().id.clone();
    let submit = |w: &World, action: &str| {
        let intent = json!({"type":action,"actorId":"p1-guard","targetId":id,
            "skillId":"ink-strike","priority":10});
        job(w).decode(&w.sight("p1"), json!({"decision":{"intents":[intent]}}))
    };
    assert!(submit(&w, "attack").is_ok());
    assert!(submit(&w, "cast").is_err());
    let a = w.actors.get_mut("p1-guard").unwrap();
    while a.walk_to(Landing::Bridge) != "idle" {}
    assert!(
        !job(&w).request(&w, &w.sight("p1"))["context"]["world"]
            .to_string()
            .contains(&id)
    );
    assert!(submit(&w, "attack").is_err());
}

#[test]
fn observation_preserves_plan_but_excludes_hidden_actors_and_private_data() {
    let mut world = world();
    publish(
        &mut world,
        json!({"sourceHash":"hash", "code":"test", "sourceMap":"private-map"}),
    );
    publish(&mut world, json!({}));
    let team = world.teams.get_mut("p1").unwrap();
    let home = team.player.home;
    team.player.plan.preset = Preset::Expand;
    team.player.plan.target = Some(home);
    world.sites.get_mut(&home).unwrap().tower = 70;
    world.actors.get_mut("p2-scout").unwrap().room_id = home;
    let sight = world.sight("p1");
    let request = job(&world).request(&world, &sight);
    let ctx = &request["context"];
    assert_eq!(
        ctx["player"]["objective"],
        world.state("p1")["objectives"][0]
    );
    assert_eq!(ctx["player"]["home"], json!(home));
    assert_eq!(
        ctx["player"]["plan"],
        json!({"preset":"expand","target":home})
    );
    assert_eq!(ctx["player"]["rule"]["preset"], "explore");
    assert_eq!(ctx["squad"]["actors"].as_array().unwrap().len(), 3);
    assert!(
        ctx["squad"]["actors"]
            .as_array()
            .unwrap()
            .iter()
            .all(|a| a["owner"] == "p1")
    );
    assert_eq!(ctx["world"]["actors"].as_array().unwrap().len(), 4);
    assert_eq!(
        ctx["world"]["rooms"].as_array().unwrap().len(),
        sight.rooms.len()
    );
    assert_eq!(ctx["world"]["buildings"][0]["hp"], 70);
    let wire = request.to_string();
    assert!(wire.contains("p2-scout"));
    for private in ["p2-guard", "ticket-", "private-map"] {
        assert!(!wire.contains(private));
    }
}

#[test]
fn script_sees_only_its_current_goal_including_completion_until_phase_change() {
    let mut world = world();
    publish(&mut world, json!({}));
    world.join("other".into());
    let view = |world: &World| {
        job(world).request(world, &world.sight("p1"))["context"]["player"]["objective"].clone()
    };
    for _ in 0..8 {
        world.advance(Default::default());
    }
    let done = view(&world);
    assert_eq!(done["state"], "completed");
    assert_eq!(done, world.state("p1")["objectives"][0]);
    assert_ne!(done, world.state("p2")["objectives"][0]);
    for (tick, id) in [(200, "shelf"), (400, "core")] {
        world.tick = tick;
        let current = view(&world);
        assert_eq!(current["objectiveId"], id);
        assert_eq!(current["state"], "active");
        assert!(current["rewardEventId"].is_null());
    }
    world.tick = 600;
    assert!(view(&world).is_null());
}

#[test]
fn patches_are_atomic_and_the_quota_counts_the_merged_memory() {
    let mut world = world();
    publish(&mut world, json!({}));
    let program = world.teams.get_mut("p1").unwrap().program.as_mut().unwrap();
    program.memory = json!({"keep":1,"edit":2,"drop":3})
        .as_object()
        .unwrap()
        .clone();
    let sight = world.sight("p1");
    let job = job(&world);
    let decode = |patch| {
        job.decode(
            &sight,
            json!({"decision":{"intents":[],"memoryPatch":patch}}),
        )
    };
    let updated = decode(json!({"remove":["drop","edit"],"set":{"edit":4}})).unwrap();
    assert_eq!(json!(updated.memory), json!({"keep":1,"edit":4}));
    assert_eq!(job.program.memory["drop"], 3);
    assert!(decode(json!({"set":{"x":"a".repeat(MAX_MEMORY_BYTES - 10)}})).is_err());
    assert!(decode(json!({"remove":[1]})).is_err());
    assert!(decode(json!({"unknown":true})).is_err());
    assert!(
        job.decode(&sight, json!({"decision":{"intents":[]}}))
            .unwrap()
            .memory
            .is_none()
    );
}

#[test]
fn rejects_impersonation_hidden_targets_and_excess_intents() {
    let mut world = world();
    publish(&mut world, json!({}));
    world.join("other".into());
    let sight = world.sight("p1");
    let decode = |intents| {
        job(&world).decode(
            &sight,
            json!({"decision":{
                "intents":intents, "memoryPatch":{"set":{"attempt":1}}
            }}),
        )
    };
    let gather = json!({"type":"gather","actorId":"p1-scout","priority":20});
    assert!(decode(json!([gather])).is_ok());
    assert!(decode(json!(vec![gather; 7])).is_err());
    assert!(decode(json!([{"type":"gather","actorId":"p2-scout","priority":10}])).is_err());
    assert!(
        decode(json!([{"type":"attack","actorId":"p1-scout","targetId":"p2-guard","priority":10}]))
            .is_err()
    );
    assert!(
        decode(json!([{"type":"move","actorId":"p1-scout","roomId":"pcg:80:0","priority":10}]))
            .is_err()
    );
}

#[tokio::test]
async fn preset_teams_do_not_require_a_runner() {
    let mut world = world();
    world.join("preset".into());
    assert!(run(&world, &ScriptWorkers::default()).await.is_empty());
}

#[test]
fn research_is_private_and_rejects_bad_decisions_before_memory() {
    let mut world = world();
    publish(&mut world, json!({}));
    world.join("other".into());
    world.teams.get_mut("p1").unwrap().economy.deposit(10);
    world.teams.get_mut("p2").unwrap().economy.deposit(20);
    let sight = world.sight("p1");
    let job = job(&world);
    let request = job.request(&world, &sight);
    let economy = &request["context"]["world"]["economy"];
    assert_eq!(*economy, world.state("p1")["economy"]);
    assert_eq!(economy["supplies"], 2);
    assert_ne!(*economy, world.state("p2")["economy"]);
    let valid = json!({"actorId":"p1-scout","roomId":"pcg:4:1","tech":"combat"});
    let decode = |study, intents| {
        job.decode(
            &sight,
            json!({"decision":{
                "intents":intents,"study":study,"memoryPatch":{"set":{"attempt":1}}
            }}),
        )
    };
    let result = decode(valid.clone(), json!([])).unwrap();
    assert_eq!(json!(result.study), valid);
    assert_eq!(result.memory.unwrap()["attempt"], 1);
    for (field, value) in [
        ("actorId", "p2-scout"),
        ("roomId", "pcg:4:0"),
        ("roomId", "pcg:80:1"),
        ("tech", "unknown"),
        ("cost", "free"),
    ] {
        let mut bad = valid.clone();
        bad[field] = json!(value);
        assert!(decode(bad, json!([])).is_err());
    }
    let gather = json!({"type":"gather","actorId":"p1-gatherer","priority":1});
    assert!(decode(valid.clone(), json!(vec![gather; 6])).is_err());
    assert!(
        decode(
            valid,
            json!([{"type":"gather","actorId":"p1-scout","priority":1}])
        )
        .is_err()
    );
    assert!(job.program.memory.is_empty());
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn documented_study_pays_from_both_transport_routes_in_v8() {
    let source = include_str!("../../../../season-economy.md")
        .split_once("```ts\n")
        .unwrap()
        .1
        .split_once("```")
        .unwrap()
        .0;
    let project = SourceProject {
        files: BTreeMap::from([("main.ts".into(), source.into())]),
        entry: Some("main.ts".into()),
    };
    let compilation = crate::script_toolchain::compile_project(&project)
        .await
        .unwrap();
    assert!(
        compilation["bundle"].is_object(),
        "{}",
        compilation["diagnostics"]
    );
    let mut world = world();
    let owner = publish(&mut world, compilation["bundle"].clone());
    let workers = ScriptWorkers::default();
    for _ in 0..11 {
        let results = run(&world, &workers).await;
        assert_eq!(results[&owner].error, None);
        world.advance(results);
    }
    let state = world.state(&owner);
    assert_eq!(state["economy"]["tech"]["logistics"], 1);
    assert_eq!(state["economy"]["lastStudy"]["tick"], 10);
    assert_eq!(state["economy"]["lastStudy"]["spent"]["cargo"], 5);
    assert_eq!(world.actors["p1-scout"].cargo, 0);
    assert_eq!(world.actors["p1-gatherer"].cargo_capacity, 15);
    assert_eq!(state["report"]["delivered"], 10);
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn documented_typescript_gathers_delivers_and_remembers_in_v8() {
    let source = include_str!("../../../../season-script.md")
        .split_once("```ts\n")
        .unwrap()
        .1
        .split_once("```")
        .unwrap()
        .0;
    let project = SourceProject {
        files: BTreeMap::from([("main.ts".into(), source.into())]),
        entry: Some("main.ts".into()),
    };
    let compilation = crate::script_toolchain::compile_project(&project)
        .await
        .unwrap();
    assert!(
        compilation["bundle"].is_object(),
        "{}",
        compilation["diagnostics"]
    );
    let mut world = world();
    let owner = publish(&mut world, compilation["bundle"].clone());
    let workers = ScriptWorkers::default();
    for tick in 1..=5 {
        let results = run(&world, &workers).await;
        let result = &results[&owner];
        assert_eq!(result.error, None);
        assert_eq!(result.intents.len(), 3);
        assert_eq!(result.memory.as_ref().unwrap()["ticks"], tick);
        assert_eq!(result.memory.as_ref().unwrap()["goal"], "delivery");
        world.advance(results);
    }
    assert_eq!(world.teams[&owner].report.delivered, 30);
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_RUNNER"]
async fn nine_seasons_share_eight_v8_workers_without_crossing_decisions() {
    let pool = ScriptWorkers::season_pool(8);
    let calendar = Schedule::new("official", 8).unwrap();
    let mut worlds = Vec::new();
    for index in 0..9 {
        let opened = index * calendar.interval;
        let mut world = World::new(calendar.current(opened), opened);
        for seat in 0..8 {
            let owner = publish(
                &mut world,
                json!({
                    "sourceHash": "shared-test",
                    "code": r#"var __arenaRule = {decide(ctx) {
                        if (ctx.memory.loop) while (true) {}
                        return {intents: [], memoryPatch: {set: {
                            observed: ctx.memory.table + ":" + ctx.player.id
                        }}};
                    }};"#
                }),
            );
            let team = world.teams.get_mut(&owner).unwrap();
            let memory = &mut team.program.as_mut().unwrap().memory;
            memory.insert("table".into(), json!(world.season.id));
            memory.insert("loop".into(), json!(index == 0 && seat == 0));
        }
        worlds.push(world);
    }
    let decisions = tokio::time::timeout(
        Duration::from_secs(20),
        futures_util::future::join_all(worlds.iter().map(|w| run(w, &pool))),
    )
    .await
    .unwrap();
    for (index, results) in decisions.into_iter().enumerate() {
        assert_eq!(results.len(), 8);
        for (owner, outcome) in results {
            if index == 0 && owner == "p1" {
                assert!(outcome.error.is_some());
                assert!(outcome.memory.is_none());
            } else {
                let expected = format!("{}:{owner}", worlds[index].season.id);
                assert_eq!(outcome.error, None, "{expected}");
                assert_eq!(outcome.memory.unwrap()["observed"], expected);
            }
        }
    }
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_RUNNER"]
async fn real_v8_isolates_a_loop_and_rejects_another_teams_actor() {
    let mut world = world();
    let bundle = |body: &str| {
        json!({
            "sourceHash": "test",
            "code": format!("var __arenaRule = {{decide(ctx){{ {body} }} }};"),
        })
    };
    let good = bundle(
        r#"
        for (const key of ["Deno", "require", "process", "fetch", "WebSocket"]) {
            if (key in globalThis) throw Error(key);
        }
        return {intents: [], memoryPatch: {set: {owner: ctx.player.id}}};
    "#,
    );
    let stuck = publish(&mut world, bundle("while (true) {}"));
    let peer = publish(&mut world, good.clone());
    let later = publish(&mut world, good);
    let invalid = publish(
        &mut world,
        bundle(
            r#"
        return {intents: [{type: "gather", actorId: "p1-scout", priority: 10}],
            memoryPatch: {set: {bad: true}}};
    "#,
        ),
    );
    world.join("preset".into());
    let workers = ScriptWorkers::default();
    let results = tokio::time::timeout(Duration::from_secs(15), run(&world, &workers))
        .await
        .unwrap();
    assert_eq!(results.len(), 4);
    for id in [stuck, invalid] {
        assert!(results[&id].error.is_some());
        assert!(results[&id].intents.is_empty());
        assert!(results[&id].memory.is_none());
    }
    for id in [peer, later] {
        assert_eq!(results[&id].error, None);
        assert_eq!(results[&id].memory.as_ref().unwrap()["owner"], id);
    }
}
