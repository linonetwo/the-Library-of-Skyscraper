use super::*;
use skyscraper_arena_server::{Command, Mode, Replay, ScenarioId};

const ID: &str = "shelf-rule";

fn project() -> SourceProject {
    SourceProject {
        entry: None,
        files: [(
            "main.ts".to_owned(),
            include_str!("../../../script-sdk/examples/shelf.ts").to_owned(),
        )]
        .into(),
    }
}

fn headers() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert("authorization", "Bearer shelf-token".parse().unwrap());
    headers
}

async fn shelf(store: &Store) -> Value {
    store
        .with_player(ID, &headers(), |s, owner| {
            Ok(json!(s.shelf_view(owner).unwrap()))
        })
        .await
        .unwrap()
}

#[test]
fn shelf_context_is_capability_gated() {
    for (mode, scenario) in [
        (Mode::Online, ScenarioId::FirstExpedition),
        (Mode::Training, ScenarioId::SealContest),
    ] {
        let mut s = Session::new_scenario(ID.into(), mode, 42, scenario);
        s.join("one".into()).unwrap();
        let snapshot = s.snapshot();
        assert!(
            player_rule_context(&s, snapshot, "p1", None)["world"]
                .get("shelf")
                .is_none()
        );
    }
}

#[tokio::test]
#[ignore = "requires TypeScript toolchain dependencies and built V8 runner"]
async fn published_shelf_rule_survives_reload_and_previews_the_recorded_discovery() {
    let directory = std::env::temp_dir().join(format!("arena-shelf-rule-{}", uuid::Uuid::new_v4()));
    let store = Store::open(directory.clone()).unwrap();
    let mut s = Session::new_scenario(ID.into(), Mode::Training, 42, ScenarioId::FirstExpedition);
    s.join("shelf-token".into()).unwrap();
    s.command("p1", Command::Pause { paused: true }).unwrap();
    store.insert(s).await;
    let Json(published) = publish(
        State(store.clone()),
        Path(ID.into()),
        headers(),
        Json(project()),
    )
    .await
    .unwrap();
    assert_eq!(published["compilation"]["diagnostics"], json!([]));
    let hash = &published["compilation"]["bundle"]["sourceHash"];
    assert!(hash.is_string());
    let snapshot = store
        .command(ID, &headers(), Command::Step { ticks: 24 })
        .await
        .unwrap();
    let known = shelf(&store).await;
    assert_eq!(known["candidate"]["key"], "7·水 / β");
    assert_eq!(known["candidate"]["effectId"], "water-1");
    assert_eq!(known["receipt"]["cargoBefore"], 4);
    assert_eq!(known["receipt"]["cargoAfter"], 1);
    assert_eq!(known["remainingTicks"], 96);
    assert_eq!(
        snapshot
            .actors
            .iter()
            .find(|a| a.id == "p1-gatherer")
            .unwrap()
            .cargo,
        1
    );
    assert!(!json!(snapshot).to_string().contains("water-1"));

    store.checkpoint().await.unwrap();
    drop(store);
    let store = Store::open(directory.clone()).unwrap();
    assert_eq!(shelf(&store).await, known);
    let Json(live) = preview(
        State(store.clone()),
        Path(ID.into()),
        headers(),
        Json(PreviewRequest::Live(project())),
    )
    .await
    .unwrap();
    assert_eq!(
        live["execution"]["decision"]["memoryPatch"]["set"]["remainingTicks"],
        96
    );
    assert_eq!(shelf(&store).await, known);
    store
        .command(ID, &headers(), Command::Step { ticks: 2 })
        .await
        .unwrap();
    let Json(state) = state(State(store.clone()), Path(ID.into()), headers())
        .await
        .unwrap();
    assert_eq!(state["sourceHash"], *hash);
    // At tick 26 the last decision observed the beginning of tick 25.
    assert_eq!(
        state["memory"],
        json!({"原文":"7·水 / β", "remainingTicks":95})
    );
    let Json(recording) =
        crate::replay_routes::export(State(store.clone()), Path(ID.into()), headers())
            .await
            .unwrap();
    let replay = Replay::from_json(&serde_json::to_vec(&recording).unwrap()).unwrap();
    let restored = Session::from_replay(&replay).unwrap();
    let final_view = shelf(&store).await;
    assert_eq!(json!(restored.shelf_view("p1").unwrap()), final_view);
    let wire = json!(replay.operations);
    let index = |action: &str| {
        wire.as_array()
            .unwrap()
            .iter()
            .position(|op| {
                let d = &op["decisions"][0];
                d["sourceHash"] == *hash && d["intents"][0]["type"] == action
            })
            .unwrap()
    };
    let scan = index("scanShelf");
    let identify = index("identifyShelf");
    assert!(scan < identify);
    let before = replay.session_after_operation(scan).unwrap();
    assert!(json!(before.shelf_view("p1").unwrap())["candidate"].is_null());
    let compare =
        json!({"operationIndex":scan+1,"a":project(),"b":project(),"initialState":"empty"});
    let Json(result) = preview(
        State(store.clone()),
        Path(ID.into()),
        headers(),
        Json(serde_json::from_value(compare).unwrap()),
    )
    .await
    .unwrap();
    let observed = &result["context"]["world"]["shelf"];
    assert_eq!(observed["candidate"], known["candidate"]);
    assert!(observed["receipt"].is_null() && observed["remainingTicks"].is_null());
    for side in ["a", "b"] {
        assert_eq!(
            result[side]["execution"]["decision"]["intents"][0]["type"],
            "gather"
        );
    }
    assert_eq!(shelf(&store).await, final_view);
    drop(store);
    std::fs::remove_dir_all(directory).unwrap();
}
