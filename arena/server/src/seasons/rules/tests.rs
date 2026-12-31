use super::super::{schedule::Schedule, world::Preset};
use super::*;
use serde_json::json;
use skyscraper_arena_server::{PublishedScript, SourceProject, script_state::MAX_MEMORY_BYTES};
use std::time::Duration;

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
    let request = job(&world).request(12, &sight);
    let ctx = &request["context"];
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
