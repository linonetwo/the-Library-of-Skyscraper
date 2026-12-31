use super::*;
use crate::seasons::{disk::Game, schedule::Schedule};

fn publish(tag: &str) -> Change {
    let project = SourceProject {
        files: [("main.ts".into(), format!("export const build='{tag}'"))].into(),
        entry: None,
    };
    Change::Publish(
        "p1".into(),
        Box::new(PublishedScript {
            project,
            bundle: json!({"sourceHash":tag, "entry":"main.ts","code":tag}),
        }),
    )
}

#[test]
fn history_survives_recovery_and_does_not_give_other_players_access() {
    let dir = std::env::temp_dir().join(format!("versions-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut world = World::new(Schedule::new("test", 16).unwrap().current(0), 0);
    world.join("a".into());
    world.join("b".into());
    world.apply(publish("first"));
    // Earlier checkpoint format: no index yet.
    world.teams.get_mut("p1").unwrap().versions.clear();
    let game = Game::from_world(world);
    disk.save(&game).unwrap();
    // A previous build journaled this change before there was a source archive.
    let row = serde_json::to_string(&(1, publish("second"))).unwrap();
    std::fs::write(dir.join("test-0.log"), format!("{row}\n")).unwrap();
    let mut game = disk.load("test-0").unwrap();
    disk.edit(&mut game, Change::Strategy("p1".into(), Plan::default()))
        .unwrap();
    let mut restored = disk.load("test-0").unwrap();
    let world = &restored.world;
    let list = world.teams["p1"].script_versions();
    assert!(list.active_source_hash.is_none());
    assert_eq!(
        list.versions[0].parent_source_hash.as_deref(),
        Some("first")
    );
    assert_eq!(
        lookup(world, "p2", "first", &disk).unwrap_err().0,
        StatusCode::NOT_FOUND
    );
    let (_, script) = lookup(world, "p1", "first", &disk).unwrap();
    assert_eq!(
        script.project.files["main.ts"],
        "export const build='first'"
    );
    disk.edit(
        &mut restored,
        Change::Publish("p1".into(), Box::new(script)),
    )
    .unwrap();
    let list = restored.world.teams["p1"].script_versions();
    assert_eq!(list.active_source_hash.as_deref(), Some("first"));
    assert_eq!(list.versions.len(), 2);
    drop(disk);
    std::fs::remove_dir_all(dir).unwrap();
}
