use super::*;
use crate::seasons::{schedule::Schedule, turn::Change};
use skyscraper_arena_server::SourceProject;

#[test]
fn preview_uses_the_same_visible_contacts_on_an_unfurnished_bridge() {
    use crate::seasons::{hall::walk::Landing, hex::Hex};
    let mut game = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    game.join("one".into());
    game.join("two".into());
    let mut recipe = json!(game.layout);
    recipe["fill"] = json!(0);
    game.layout = serde_json::from_value(recipe).unwrap();
    for (id, goal) in [("p1-guard", Landing::West), ("p2-scout", Landing::Bridge)] {
        let a = game.actors.get_mut(id).unwrap();
        a.room_id = Hex(2, -1);
        for _ in 0..50 {
            a.walk_to(goal);
        }
    }
    let preview = Preview::capture(&game, "p1");
    for w in [&game, &preview.frame] {
        assert!(w.sight("p1").actors.iter().any(|a| a.id == "p2-scout"));
    }
}

async fn compile(source: &str) -> PublishedScript {
    let project = SourceProject {
        files: [("main.ts".into(), source.into())].into(),
        entry: None,
    };
    let compilation = crate::script_toolchain::compile_project(&project)
        .await
        .unwrap();
    assert!(
        compilation["bundle"].is_object(),
        "{}",
        compilation["diagnostics"]
    );
    PublishedScript {
        project,
        bundle: compilation["bundle"].clone(),
    }
}

#[test]
fn preview_matches_each_visible_warning_and_guard_to_its_room() {
    use crate::seasons::hex::Hex;
    let mut w = World::new(Schedule::new("test", 4).unwrap().current(0), 399);
    w.configure_pve(false, true);
    let owner = w.join("seat".into());
    w.actors.get_mut("p1-scout").unwrap().room_id = Hex(4, 1);
    w.actors.get_mut("p1-guard").unwrap().room_id = Hex(0, 0);
    for room in [Hex(4, 1), Hex(-4, 1)] {
        w.resource_pve
            .as_mut()
            .unwrap()
            .studied(399, room, &w.season);
    }
    for tick in 400..=402 {
        w.tick = tick;
        w.resource_pve.as_mut().unwrap().advance(tick, &w.season);
        let preview = Preview::capture(&w, &owner);
        let view = |w: &World| {
            let sight = w.sight(&owner);
            json!([sight.rooms, sight.actors])
        };
        assert_eq!(view(&preview.frame), view(&w));
        let ids: Vec<_> = preview.frame.guards().map(|a| a.id.as_str()).collect();
        if tick == 402 {
            assert_eq!(ids, ["pve:0:0:402", "pve:4:1:402"]);
            assert_eq!(w.guards().count(), 3);
        } else {
            assert!(ids.is_empty());
        }
    }
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn resource_warning_and_visible_target_match_preview_and_live_v8() {
    let mut w = World::new(Schedule::new("test", 4).unwrap().current(0), 0);
    w.configure_pve(true, false);
    let owner = w.join("seat".into());
    let script = compile(include_str!(
        "../../../../../script-sdk/examples/season-resource.ts"
    ))
    .await;
    w.apply(Change::Publish(owner.clone(), Box::new(script.clone())));
    let workers = ScriptWorkers::default();
    for tick in 0..8 {
        if tick == 2 || tick == 4 {
            let before = json!(w);
            let preview = Preview::capture(&w, &owner)
                .compare(script.clone(), &workers)
                .await;
            assert_eq!(preview["active"]["orders"], preview["draft"]["orders"]);
            if tick == 2 {
                assert_eq!(
                    preview["draft"]["orders"]["p1-gatherer"]["target"],
                    "pcg:4:0"
                );
            } else {
                assert_eq!(
                    preview["draft"]["orders"]["p1-guard"]["target"],
                    w.guards().next().unwrap().id
                );
            }
            assert_eq!(json!(w), before);
            w = serde_json::from_value(before).unwrap();
        }
        let results = crate::seasons::rules::run(&w, &workers).await;
        assert_eq!(results[&owner].error, None);
        w.advance(results);
    }
    assert_eq!(w.actors["p1-guard"].hp, 20);
    assert_eq!(w.teams[&owner].report.delivered, 10);
    assert!(w.guards().next().is_none());
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn draft_and_live_compare_one_frozen_frame_without_committing_their_memory() {
    let mut world = World::new(Schedule::new("test", 4).unwrap().current(0), 0);
    let owner = world.join("seat".into());
    world.join("other".into());
    let source = include_str!("../../../../../season-script.md")
        .split_once("```ts\n")
        .unwrap()
        .1
        .split_once("```")
        .unwrap()
        .0;
    let active = compile(source).await;
    let draft = compile(
        r#"
        import type { RuleDecisionResult } from '@skyscraper/arena-script-sdk';
        export function decide(): RuleDecisionResult {
          const actorId = 'p1-guard';
          return { intents:[{actorId, type:'deliver',priority:3},
            {actorId, type:'gather',priority:7}], memoryPatch:{set:{attempt:1}} };
        }"#,
    )
    .await;
    world.apply(Change::Publish(owner.clone(), Box::new(active)));
    let preview = Preview::capture(&world, &owner);
    assert_eq!(preview.frame.teams.len(), 1);
    assert!(preview.frame.tickets.is_empty());
    world.tick += 1;
    let before = json!(world);
    let view = preview.compare(draft, &ScriptWorkers::default()).await;
    assert_eq!(view["tick"], 0);
    assert_eq!(view["active"]["orders"]["p1-guard"]["type"], "move");
    assert_eq!(view["draft"]["orders"]["p1-guard"]["type"], "gather");
    assert_eq!(view["draft"]["orders"]["p1-scout"]["type"], "wait");
    assert_eq!(json!(world), before);
}
