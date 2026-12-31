use super::*;
use crate::seasons::{schedule::Schedule, world::Preset};
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

fn source(label: &str) -> SourceProject {
    SourceProject {
        files: [("main.ts".into(), label.into())].into(),
        entry: None,
    }
}

async fn compiled(project: &SourceProject) -> Result<Value, Error> {
    Ok(json!({"bundle": {"sourceHash":project.files["main.ts"], "code":""}}))
}

async fn table() -> (Hub, String, std::path::PathBuf) {
    let root = std::env::temp_dir().join(format!("season-edits-{}", Uuid::new_v4()));
    let (stop, shutdown) = watch::channel(false);
    let schedule = Schedule::new("short", 8).unwrap();
    let hub = Hub::open(root.clone(), schedule, shutdown).await.unwrap();
    // Exercise the real write path but don't advance a live clock in this test.
    stop.send_replace(true);
    let table = &hub.list().await[0];
    let id = table.game.read().await.world.season.id.clone();
    (hub, id, root)
}

async fn seat(hub: &Hub, id: &str) -> HeaderMap {
    let response = join(State(hub.clone()), Path(id.into()), HeaderMap::new())
        .await
        .unwrap()
        .into_response();
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let body = axum::body::to_bytes(response.into_body(), 4096)
        .await
        .unwrap();
    let seat: Value = serde_json::from_slice(&body).unwrap();
    let mut headers = HeaderMap::new();
    let bearer = format!("Bearer {}", seat["token"].as_str().unwrap());
    headers.insert("authorization", bearer.parse().unwrap());
    headers
}

// Pause exactly between authentication and commit, without relying on compiler speed.
async fn pending(
    hub: &Hub,
    id: &str,
    headers: &HeaderMap,
) -> (oneshot::Sender<()>, tokio::task::JoinHandle<Reply>) {
    let (started, ready) = oneshot::channel();
    let (release, waiting) = oneshot::channel();
    let task = tokio::spawn(publish_with(
        hub.clone(),
        id.into(),
        headers.clone(),
        source("slow"),
        async move |project| {
            started.send(()).unwrap();
            waiting.await.unwrap();
            compiled(project).await
        },
    ));
    ready.await.unwrap();
    (release, task)
}

#[tokio::test]
async fn a_pause_during_compilation_only_restricts_new_seats() {
    let (hub, id, root) = table().await;
    let headers = seat(&hub, &id).await;
    let (resume, task) = pending(&hub, &id, &headers).await;
    std::fs::write(hub.disk.root.join("admission.paused"), []).unwrap();
    resume.send(()).unwrap();
    let Json(published) = task.await.unwrap().unwrap();
    assert_eq!(published["script"]["sourceHash"], "slow");
    let Json(saved) = project(State(hub), Path(id), headers).await.unwrap();
    assert_eq!(saved["files"]["main.ts"], "slow");
    std::fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn same_preset_supersedes_only_its_own_teams_pending_compilation() {
    let (hub, id, root) = table().await;
    let a = seat(&hub, &id).await;
    let b = seat(&hub, &id).await;
    let (resume_a, old_a) = pending(&hub, &id, &a).await;
    let (resume_b, old_b) = pending(&hub, &id, &b).await;
    let Json(updated) = strategy(
        State(hub.clone()),
        Path(id.clone()),
        a.clone(),
        Json(Plan::default()),
    )
    .await
    .unwrap();
    assert!(updated["script"].is_null());
    resume_a.send(()).unwrap();
    resume_b.send(()).unwrap();
    assert_eq!(old_a.await.unwrap().unwrap_err().0, StatusCode::CONFLICT);
    let Json(published) = old_b.await.unwrap().unwrap();
    assert_eq!(published["script"]["sourceHash"], "slow");
    let game = hub.disk.load(&id).unwrap();
    assert_eq!(game.world.teams["p1"].player.plan.preset, Preset::Gather);
    assert!(game.world.teams["p1"].program.is_none());
    assert!(game.world.teams["p2"].program.is_some());
    std::fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn later_publication_wins_even_if_the_older_compiler_finishes_last() {
    let (hub, id, root) = table().await;
    let headers = seat(&hub, &id).await;
    let (resume, old) = pending(&hub, &id, &headers).await;
    let Json(updated) = publish_with(
        hub.clone(),
        id.clone(),
        headers.clone(),
        source("new"),
        compiled,
    )
    .await
    .unwrap();
    assert_eq!(updated["script"]["sourceHash"], "new");
    resume.send(()).unwrap();
    assert_eq!(old.await.unwrap().unwrap_err().0, StatusCode::CONFLICT);
    let Json(saved) = project(State(hub), Path(id), headers).await.unwrap();
    assert_eq!(saved["files"]["main.ts"], "new");
    std::fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn direct_rollback_invalidates_an_in_flight_compile() {
    let (hub, id, root) = table().await;
    let headers = seat(&hub, &id).await;
    let (resume, old) = pending(&hub, &id, &headers).await;

    // Rollback applies an archived bundle without registering a new compile.
    let archived = PublishedScript {
        project: source("archived"),
        bundle: json!({"sourceHash":"archived", "code":""}),
    };
    let table = hub.table(&id).await.unwrap();
    {
        let _writer = table.writer.lock().await;
        let mut game = table.game.write().await;
        game.world
            .apply(Change::Publish("p1".into(), Box::new(archived)));
    }
    resume.send(()).unwrap();
    let status = old.await.unwrap().err().map(|(status, _)| status);
    let Json(saved) = project(State(hub), Path(id), headers).await.unwrap();
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(status, Some(StatusCode::CONFLICT));
    assert_eq!(saved["files"]["main.ts"], "archived");
}
