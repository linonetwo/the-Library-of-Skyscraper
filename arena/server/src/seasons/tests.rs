use super::{
    disk::{Disk, Game},
    hex::Hex,
    orders::Order,
    schedule::{Phase, Schedule},
    turn::Change,
    world::{Plan, Preset, World},
};
use std::collections::{BTreeMap, BTreeSet};

#[tokio::test]
async fn invitations_survive_empty_waves_and_recipe_changes() {
    use super::hub::{Hub, now};
    use tokio::sync::watch;
    let root = std::env::temp_dir().join(format!("season-open-{}", uuid::Uuid::new_v4()));
    let (_stop, shutdown) = watch::channel(true);
    let schedule = Schedule::new("test", 8).unwrap();
    let time = now();
    let previous = schedule.current(time - schedule.interval);
    let current = schedule.current(time);
    {
        let disk = Disk::open(root.join("seasons/test")).unwrap();
        disk.save(&Game::from_world(World::new(
            previous.clone(),
            previous.opens_at,
        )))
        .unwrap();
    }
    let hub = Hub::open(root.clone(), Schedule::new("test", 16).unwrap(), shutdown)
        .await
        .unwrap();
    let listed = hub.table(&previous.id).await.unwrap();
    let game = listed.game.read().await;
    assert_eq!(game.world.season.capacity, 8);
    assert!(game.world.tick >= previous.tick_at(time));
    let fresh = hub.disk.load(&current.id).unwrap();
    assert!(fresh.world.teams.is_empty());
    assert_eq!(fresh.world.season.capacity, 16);
    std::fs::remove_dir_all(root).unwrap();
}

fn arena(teams: usize) -> World {
    let mut world = World::new(Schedule::new("test", 256).unwrap().current(0), 0);
    for i in 0..teams {
        world.join(format!("t{i}"));
    }
    world
}

#[test]
fn shared_floor_has_separate_spawns_and_personal_sight() {
    let world = arena(256);
    let bases: BTreeSet<_> = world.teams.values().map(|t| t.player.home).collect();
    assert_eq!(bases.len(), 256);
    assert!(
        bases
            .iter()
            .all(|&a| bases.iter().all(|&b| a == b || a.distance(b) >= 4))
    );
    let view = world.state("p1");
    assert_eq!(view["rooms"].as_array().unwrap().len(), 19);
    assert_eq!(view["actors"].as_array().unwrap().len(), 3);
    assert_eq!(view["standings"].as_array().unwrap().len(), 256);
    assert!(
        view["standings"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["rank"] == 1)
    );
}

#[test]
fn unattended_delivery_builds_a_tower_then_settles() {
    let mut w = arena(1);
    for _ in 0..40 {
        w.advance(BTreeMap::new());
    }
    let p = &w.teams["p1"];
    assert!(p.report.delivered >= 10);
    assert_eq!(p.player.materials, 12 + p.report.delivered - 20);
    assert_eq!(w.room(p.player.home.step(Hex(0, 0))).tower, 100);
    w.tick = 599;
    w.advance(BTreeMap::new());
    assert_eq!(w.phase(), Phase::Settled);
    let final_state = w.state("p1");
    assert_eq!(final_state["result"]["rank"], 1);
    w.advance(BTreeMap::new());
    assert_eq!(w.state("p1"), final_state);
}

#[test]
fn reassignment_finishes_delivery_before_contesting_an_open_objective() {
    let mut w = arena(1);
    for _ in 0..3 {
        w.advance(BTreeMap::new());
    }
    let cargo = w.actors["p1-scout"].cargo;
    assert!(cargo > 0);
    w.apply(Change::Strategy(
        "p1".into(),
        Plan {
            preset: Preset::Expand,
            target: None,
            study: None,
        },
    ));
    for _ in 0..6 {
        w.advance(BTreeMap::new());
    }
    let scout = &w.actors["p1-scout"];
    assert_eq!(scout.cargo, 0);
    assert!(w.teams["p1"].report.delivered >= cargo);
    assert_eq!(w.room(scout.room_id).owner, Some("p1"));
    assert_ne!(scout.room_id, Hex::default());
}

#[test]
fn opposing_fatal_hits_resolve_together() {
    let mut w = arena(2);
    for id in ["p1-guard", "p2-guard"] {
        let a = w.actors.get_mut(id).unwrap();
        a.hp = 20;
        a.room_id = Hex(2, -1);
        a.cargo = 5;
    }
    let hits = BTreeMap::from([
        ("p1-guard".into(), Order::Attack("p2-guard".into())),
        ("p2-guard".into(), Order::Attack("p1-guard".into())),
    ]);
    w.fight(&hits);
    assert!(
        hits.keys()
            .all(|id| w.actors[id].hp == 0 && w.actors[id].cargo == 0)
    );
    for _ in 0..8 {
        w.advance(BTreeMap::new());
    }
    for id in hits.keys() {
        let a = &w.actors[id];
        assert_eq!(a.hp, 100);
        assert_eq!(a.room_id, w.teams[&a.owner].player.home);
    }
}

#[test]
fn core_is_gated_and_contested_rooms_hold_their_previous_owner() {
    let mut w = arena(2);
    let core = Hex(0, 0);
    let claim = || BTreeMap::from([("p1-scout".into(), Order::Claim)]);
    w.actors.get_mut("p1-scout").unwrap().room_id = core;
    w.act(claim());
    assert_eq!(w.room(core).owner, None);
    w.tick = 400;
    w.act(claim());
    assert_eq!(w.room(core).owner, Some("p1"));
    w.actors.get_mut("p2-scout").unwrap().room_id = core;
    w.act(BTreeMap::from([("p2-scout".into(), Order::Claim)]));
    assert_eq!(w.room(core).owner, Some("p1"));
}

#[test]
fn acknowledged_edit_survives_exit_between_ticks() {
    let path = std::env::temp_dir().join(format!("arena-test-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(path.clone()).unwrap();
    let mut game = Game::from_world(arena(0));
    disk.save(&game).unwrap();
    let id = disk.edit(&mut game, Change::Join("ticket".into())).unwrap();
    disk.edit(
        &mut game,
        Change::Strategy(
            id,
            Plan {
                preset: Preset::Defend,
                target: None,
                study: None,
            },
        ),
    )
    .unwrap();
    let saved = disk.load(&game.world.season.id).unwrap();
    assert_eq!(saved.world.teams["p1"].player.plan.preset, Preset::Defend);
    assert_eq!(saved.world.tickets["ticket"], "p1");
    disk.save(&saved).unwrap();
    assert_eq!(
        disk.load(&game.world.season.id).unwrap().world.state("p1"),
        game.world.state("p1")
    );
    drop(disk);
    std::fs::remove_dir_all(path).unwrap();
}
