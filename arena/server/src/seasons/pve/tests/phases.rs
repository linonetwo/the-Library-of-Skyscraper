use super::*;
use crate::seasons::{
    disk::{Disk, Game},
    economy::Tech,
};

const SHELF: Hex = Hex(4, 1);

fn test_table(tick: u64) -> World {
    let mut w = World::new(Schedule::new("test", 8).unwrap().current(0), tick);
    w.configure_pve(false, true);
    w.join("first".into());
    w
}

fn prepare_study(w: &mut World, room: Hex) {
    w.sites.entry(room).or_default().owner = Some("p1".into());
    let team = w.teams.get_mut("p1").unwrap();
    team.player.plan.target = Some(room);
    team.player.plan.study = Some(Tech::Combat);
    team.economy.trip = Some((room, Tech::Combat));
    team.economy.deposit(5);
    team.economy.income(3, 3);
    let actor = w.actors.get_mut("p1-scout").unwrap();
    actor.room_id = room;
    actor.cargo = 5;
}

fn reopen(game: Game) -> Game {
    let path = std::env::temp_dir().join(format!("arena-pve-{}", uuid::Uuid::new_v4()));
    let id = game.world.season.id.clone();
    Disk::open(path.clone()).unwrap().save(&game).unwrap();
    drop(game);
    let saved = Disk::open(path.clone()).unwrap().load(&id).unwrap();
    std::fs::remove_dir_all(path).unwrap();
    saved
}

#[test]
fn only_the_first_paid_study_per_shelf_in_expansion_warns() {
    let mut w = test_table(200);
    prepare_study(&mut w, SHELF);
    let study = |w: &mut World, contested| w.study("p1-scout", SHELF, Tech::Combat, contested);
    assert_eq!(study(&mut w, true), Some("contested"));
    w.actors.get_mut("p1-scout").unwrap().cargo = 0;
    assert_eq!(study(&mut w, false), Some("cargo"));
    assert!(json!(w.room(SHELF).pve).get("spawnAtTick").is_none());
    w.actors.get_mut("p1-scout").unwrap().cargo = 5;
    assert_eq!(study(&mut w, false), None);
    assert_eq!(json!(w.room(SHELF).pve)["spawnAtTick"], 203);
    w.tick = 260;
    let points = w.resource_pve.as_mut().unwrap();
    for tick in 201..=w.tick {
        points.advance(tick, &w.season);
    }
    let mut w = reopen(Game::from_world(w)).world;
    prepare_study(&mut w, SHELF);
    assert_eq!(study(&mut w, false), None);
    assert!(json!(w.room(SHELF).pve).get("spawnAtTick").is_none());
    let next = Hex(-4, 1);
    prepare_study(&mut w, next);
    assert_eq!(w.study("p1-scout", next, Tech::Combat, false), None);
    assert_eq!(json!(w.room(next).pve)["spawnAtTick"], 263);
}

#[test]
fn core_warns_before_each_wave_not_every_tick_or_after_settlement() {
    let mut w = test_table(410);
    let forecast = |w: &World| json!(w.room(CORE).pve)["spawnAtTick"].clone();
    assert_eq!(forecast(&w), 412);
    advance(&mut w, 2);
    let id = "pve:0:0:412";
    assert_eq!(w.combatant(id).unwrap().hp, 80);
    advance(&mut w, ACTIVE as usize);
    assert!(w.combatant(id).is_none());
    let mut w = reopen(Game::from_world(w)).world;
    advance(&mut w, COOLDOWN as usize - 1);
    assert!(forecast(&w).is_null());
    advance(&mut w, 1);
    assert_eq!(forecast(&w), 468);
    advance(&mut w, 2);
    assert_eq!(w.combatant("pve:0:0:468").unwrap().hp, 80);
    assert!(forecast(&test_table(598)).is_null());
}

#[test]
fn simultaneous_shelf_and_core_follow_the_same_clock_across_restarts() {
    let mut w = test_table(399);
    w.join("second".into());
    prepare_study(&mut w, SHELF);
    w.actors.get_mut("p1-guard").unwrap().room_id = SHELF;
    w.teams.get_mut("p2").unwrap().player.plan.target = Some(CORE);
    w.actors.get_mut("p2-guard").unwrap().room_id = CORE;
    advance(&mut w, 1);
    assert_eq!(w.teams["p1"].economy.level(Tech::Combat), 1);
    assert_eq!(w.actors["p1-scout"].cargo, 0);
    for (team, room, trigger) in [("p1", SHELF, "research_started"), ("p2", CORE, "time")] {
        let marker = json!({"trigger":trigger,"threshold":1,"spawnAtTick":402});
        assert_eq!(json!(w.room(room).pve), marker);
        assert_eq!(w.hall(room, team)["pve"], marker);
    }
    let mut saved = Game::from_world(serde_json::from_value(json!(w)).unwrap());
    for steps in [1, 1, 1, 3, 24, 2] {
        saved = reopen(saved);
        advance(&mut w, steps);
        advance(&mut saved.world, steps);
        assert_eq!(json!(saved.world), json!(w));
        if w.tick == 401 {
            assert_eq!(w.guards().count(), 0);
        } else if w.tick == 402 {
            assert_eq!(w.guards().count(), 2);
        } else if w.tick == 403 {
            for (team, own, other) in [
                ("p1", "pve:4:1:402", "pve:0:0:402"),
                ("p2", "pve:0:0:402", "pve:4:1:402"),
            ] {
                let frames = saved.world.timeline(team, Default::default());
                let frame = frames["frames"].as_array().unwrap().last().unwrap();
                assert_eq!(
                    frame["actors"][2]["pveHit"],
                    json!({"source":own,"damage":20})
                );
                assert!(!frame.to_string().contains(other));
                assert!(!saved.world.state(team).to_string().contains(other));
            }
        }
    }
}
