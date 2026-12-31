use super::*;
use crate::seasons::{hall::walk::Landing, orders::Order, schedule::Schedule, world::Site};

fn duel() -> World {
    let mut w = World::new(
        Schedule::new("short", 16)
            .unwrap()
            .with_minimum(2)
            .current(0),
        0,
    );
    w.join("player".into());
    for _ in 0..6 {
        w.advance(Default::default());
    }
    w
}

#[test]
fn cargo_on_an_unseen_bridge_cannot_redirect_the_guard() {
    let mut w = duel();
    let original = w.teams["bot-1"].player.plan.target;
    let target = Hex(4, -2);
    assert_ne!(original, Some(target));
    let a = w.actors.get_mut("p1-gatherer").unwrap();
    a.room_id = target;
    a.cargo = 10;
    while a.walk_to(Landing::Bridge) != "idle" {}
    assert!(
        !w.sight("bot-1")
            .actors
            .iter()
            .any(|a| a.id == "p1-gatherer")
    );
    w.update_opponents();
    assert_eq!(w.teams["bot-1"].player.plan.target, original);
}

#[test]
fn explicit_fill_only_changes_strategy_on_short_shards() {
    for profile in ["official", "test", "short"] {
        let schedule = Schedule::new(profile, 16)
            .unwrap()
            .on_shard(2)
            .with_minimum(4);
        let mut w = World::new(schedule.current(0), 0);
        w.join("player".into());
        for _ in 0..6 {
            w.advance(Default::default());
        }
        let defender = &w.teams["bot-3"].player;
        assert_eq!(
            defender.plan.target != Some(defender.home),
            profile == "short"
        );
    }
}

#[test]
fn pre_fill_checkpoint_freezes_policy_and_official_stays_human_only() {
    let mut w = World::new(Schedule::new("short", 16).unwrap().current(0), 0);
    w.join("first".into());
    let mut saved = serde_json::to_value(&w).unwrap();
    assert_eq!(saved["frontline_bots"], true);
    saved.as_object_mut().unwrap().remove("frontline_bots");
    let mut old: World = serde_json::from_value(saved).unwrap();
    let mut official = World::new(Schedule::new("official", 256).unwrap().current(0), 0);
    official.join("first".into());
    for _ in 0..6 {
        for table in [&mut w, &mut old, &mut official] {
            table.advance(Default::default());
        }
    }
    assert_eq!(official.teams.len(), 1);
    assert_eq!(official.summary()["bots"], 0);
    let home = old.teams["bot-3"].player.home;
    assert_eq!(old.teams["bot-3"].player.plan.target, Some(home));
    assert_ne!(w.teams["bot-3"].player.plan.target, Some(home));
    for mut table in [w, old] {
        let mut restored: World =
            serde_json::from_slice(&serde_json::to_vec(&table).unwrap()).unwrap();
        for _ in 0..18 {
            table.advance(Default::default());
            restored.advance(Default::default());
        }
        assert_eq!(
            serde_json::to_value(table).unwrap(),
            serde_json::to_value(restored).unwrap()
        );
    }
}

#[test]
fn visible_cargo_draws_the_guard_but_an_intruder_takes_priority() {
    let mut w = duel();
    let target = Hex(4, -2);
    let invader = Hex(4, -3);
    let hauler = w.actors.get_mut("p1-gatherer").unwrap();
    hauler.room_id = target;
    hauler.cargo = 5;
    w.update_opponents();
    assert_eq!(w.teams["bot-1"].player.plan.target, Some(target));
    let orders = w.orders(&Default::default());
    assert_eq!(orders["bot-1-guard"], Order::Move(target));
    w.actors.get_mut("p1-guard").unwrap().room_id = invader;
    w.update_opponents();
    assert_eq!(
        w.orders(&Default::default())["bot-1-guard"],
        Order::Move(invader)
    );
    w.advance(Default::default());
    assert_eq!(w.actors["bot-1-guard"].room_id, invader);
}

fn shared_line(escorted: bool) -> World {
    // Same map, real loads, full health. The only difference is whether
    // the guard starts alongside the gatherer or is returning from afar.
    let season = Schedule::new("short", 16)
        .unwrap()
        .with_minimum(2)
        .current(10800);
    let mut w = World::new(season, 10806);
    w.join("player".into());
    if !escorted {
        w.actors.get_mut("p1-guard").unwrap().room_id = Hex(3, 4);
    }
    w.spawn_team("bot-1".into());
    w.teams.get_mut("bot-1").unwrap().player.plan.preset = Preset::Expand;
    let target = Hex(4, -2);
    assert_eq!(w.kind(target), Kind::Resource);
    w.teams.get_mut("p1").unwrap().player.plan.target = Some(target);
    for _ in 0..3 {
        w.advance(Default::default());
    }
    assert_eq!(w.actors["p1-gatherer"].cargo, 5);
    assert_eq!(w.teams["bot-1"].player.plan.target, Some(target));
    w.advance(Default::default());
    assert_eq!(w.actors["p1-gatherer"].cargo, 10);
    assert_eq!(w.actors["bot-1-guard"].room_id, target);
    assert_eq!(
        w.orders(&Default::default())["bot-1-guard"],
        Order::Attack("p1-gatherer".into())
    );
    for _ in 0..3 {
        w.advance(Default::default());
    }
    w
}

#[test]
fn intercept_a_real_load_but_escort_can_save_it() {
    let lost = shared_line(false);
    let a = &lost.actors["p1-gatherer"];
    assert_eq!((a.hp, a.cargo, a.room_id), (0, 0, Hex(4, -2)));
    assert_eq!(lost.teams["p1"].report.delivered, 0);
    let mut saved = shared_line(true);
    let a = &saved.actors["p1-gatherer"];
    assert_eq!((a.hp, a.cargo, a.room_id), (5, 10, Hex(4, -1)));
    for _ in 0..12 {
        saved.advance(Default::default());
    }
    assert!(saved.teams["p1"].report.delivered >= 10);
}

#[test]
fn enemy_resource_tower_fires_before_siege_and_capture_does_not_redirect_supply() {
    let mut w = duel();
    // The normal nearest stockpile (including the coordinate tie-break).
    let target = Hex(3, -4);
    w.sites.insert(
        target,
        Site {
            owner: Some("p1".into()),
            tower: 100,
            ..Default::default()
        },
    );
    w.update_opponents();
    let orders = w.orders(&Default::default());
    assert_eq!(orders["bot-1-guard"], Order::Move(target));
    assert_ne!(orders["bot-1-gatherer"], Order::Move(target));
    w.advance(Default::default());
    for hp in [50, 0] {
        w.advance(Default::default());
        assert_eq!(w.sites[&target].tower, hp);
        assert_eq!(w.sites[&target].owner.as_deref(), Some("p1"));
    }
    assert_eq!(w.actors["bot-1-guard"].hp + w.actors["bot-1-scout"].hp, 160);
    w.advance(Default::default());
    assert_eq!(w.sites[&target].owner.as_deref(), Some("bot-1"));
}
