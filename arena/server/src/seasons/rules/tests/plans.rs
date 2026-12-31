use super::*;
use crate::seasons::{rules::preview::Preview, turn::Change};

fn assignment(actor: &str, room: &str) -> Value {
    json!({"type":"upsert","task":{"id":"haul","actorId":actor,"roomId":room,
        "kind":"deliver","priority":70,"status":"blocked","blockedReason":"empty"}})
}

#[test]
fn receipt_is_private_and_a_bad_patch_discards_the_whole_draft() {
    let mut w = world();
    publish(&mut w, json!({"sourceHash":"v1"}));
    w.join("second".into());
    let request = |w: &World, patches: Value| {
        job(w).decode(&w.sight("p1"),
        json!({"decision":{"intents":[],"taskPatches":patches,"memoryPatch":{"set":{"attempt":1}}}}))
    };
    let task = assignment("p1-gatherer", "pcg:4:0");
    for bad in [
        assignment("p2-scout", "pcg:4:0"),
        assignment("p1-guard", "pcg:70:70"),
    ] {
        assert!(request(&w, json!([task, bad])).is_err());
        assert_eq!(w.state("p1")["tasks"]["items"], json!([]));
        assert!(job(&w).program.memory.is_empty());
    }
    let draft = request(&w, json!([task])).unwrap();
    assert!(job(&w).team.tasks.is_empty());
    w.advance([("p1".into(), draft)].into());
    let receipt = &w.state("p1")["tasks"]["items"][0];
    assert_eq!(receipt["sourceHash"], "v1");
    assert_eq!(receipt["updatedAtTick"], 0);
    assert_eq!(receipt["blockedReason"], "empty");
    assert_eq!(w.state("p2")["tasks"]["items"], json!([]));
    let change = &w.timeline("p1", Default::default())["frames"][0]["taskChanges"];
    assert_eq!(*change, json!({"blocked":1,"removed":0,"upserted":1}));
    let next = request(&w, json!([{"type":"remove","taskId":"haul"}])).unwrap();
    w.advance([("p1".into(), next)].into());
    assert_eq!(w.state("p1")["tasks"]["items"], json!([]));
    assert_eq!(
        w.timeline("p1", Default::default())["frames"][1]["taskChanges"]["removed"],
        1
    );
}

#[tokio::test]
#[ignore = "requires ARENA_SCRIPT_TOOLCHAIN and ARENA_SCRIPT_RUNNER"]
async fn real_supply_plan_survives_reload_and_program_handover() {
    let workers = ScriptWorkers::default();
    let mut w = world();
    w.join("first".into());
    let source = include_str!("../../../../../script-sdk/examples/season-tasks.ts");
    for revision in ["a", "b"] {
        let project = SourceProject {
            entry: None,
            files: [("main.ts".into(), format!("{source}\n// {revision}"))].into(),
        };
        let output = crate::script_toolchain::compile_project(&project)
            .await
            .unwrap();
        assert!(output["bundle"].is_object(), "{}", output["diagnostics"]);
        let program = PublishedScript {
            project,
            bundle: output["bundle"].clone(),
        };
        let before = w.state("p1")["tasks"].clone();
        let trial = Preview::capture(&w, "p1")
            .compare(program.clone(), &workers)
            .await;
        assert_eq!(trial["draft"]["error"], Value::Null);
        assert_eq!(w.state("p1")["tasks"], before);
        w.apply(Change::Publish("p1".into(), Box::new(program)));
        assert_eq!(w.state("p1")["tasks"], before);
        let result = run(&w, &workers).await;
        assert_eq!(result["p1"].error, None);
        w.advance(result);
        let plan = &w.state("p1")["tasks"];
        assert_eq!(trial["draft"]["tasks"], *plan);
        assert_eq!(plan["items"][0]["kind"], "gather");
        assert_eq!(plan["items"][0]["updatedAtTick"], 0);
        w = serde_json::from_value(json!(w)).unwrap();
    }
    for _ in 0..2 {
        let actions = run(&w, &workers).await;
        w.advance(actions);
    }
    assert_eq!(w.state("p1")["tasks"]["items"][0]["kind"], "deliver");
    assert!(w.teams["p1"].report.delivered > 0);
}
