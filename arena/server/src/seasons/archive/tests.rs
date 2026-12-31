use super::*;
use crate::seasons::{disk::Game, schedule::Schedule};

fn fixture() -> (Disk, World) {
    let root = std::env::temp_dir().join(format!("results-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(root).unwrap();
    let mut world = World::new(Schedule::new("test", 4).unwrap().current(0), 0);
    world.join("first".into());
    world.join("second".into());
    world.spawn_team("bot-1".into());
    world.tick = 599;
    world.advance(Default::default());
    (disk, world)
}

#[test]
fn concurrent_readers_repair_once_without_replaying_the_journal() {
    let (disk, world) = fixture();
    let dir = disk.root.clone();
    let expected = world.report_for("p1");
    assert_eq!(expected["season"]["bots"], 1);
    assert_eq!(expected["standings"].as_array().unwrap().len(), 3);
    disk.save(&Game::from_world(world)).unwrap();
    let archive = dir.join("test-0.results");
    let journal = dir.join("test-0.log");
    fs::write(&journal, b"incomplete").unwrap();
    fs::write(&archive, b"{").unwrap();
    drop(disk);
    let disk = Disk::open(dir.clone()).unwrap();
    std::thread::scope(|scope| {
        for _ in 0..8 {
            scope.spawn(|| {
                let result = disk.results("test-0").unwrap();
                assert_eq!(result.personal("first").unwrap(), expected);
            });
        }
    });
    assert_eq!(fs::read(journal).unwrap(), b"incomplete");
    let copies: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|f| f.unwrap().path())
        .filter(|p| p.to_string_lossy().contains(".results.corrupt-"))
        .collect();
    assert_eq!(copies.len(), 1);
    assert_eq!(fs::read(&copies[0]).unwrap(), b"{");
    assert_eq!(disk.results("test-0").unwrap().cards.len(), 2);
    fs::remove_file(dir.join("test-0.json")).unwrap();
    assert_eq!(
        disk.results("test-0").unwrap().personal("first").unwrap(),
        expected
    );
    assert!(
        disk.results("test-0")
            .unwrap()
            .personal("unknown")
            .is_none()
    );
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_wrong_or_incomplete_checkpoint_cannot_replace_an_archive() {
    let (disk, world) = fixture();
    let dir = disk.root.clone();
    let archive = dir.join("test-0.results");
    let mut damaged = world.results();
    damaged.cards.remove("first");
    let original = serde_json::to_vec(&damaged).unwrap();
    fs::write(&archive, &original).unwrap();
    assert!(disk.results("test-0").is_err());
    let mut game = Game::from_world(world);
    for (id, tick) in [("test-120", 600), ("test-0", 599)] {
        game.world.season.id = id.into();
        game.world.tick = tick;
        disk.store("test-0", &serde_json::to_vec(&game).unwrap())
            .unwrap();
        assert!(disk.results("test-0").is_err());
        assert_eq!(fs::read(&archive).unwrap(), original);
    }
    game.world.tick = 600;
    disk.save(&game).unwrap();
    assert!(disk.results("test-0").unwrap().personal("first").is_some());
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}
