use super::encounter::{ACTIVE, COOLDOWN, WARNING};
use super::*;
use crate::seasons::{hall::walk::Landing, orders::Order, schedule::Schedule};
use serde_json::json;

mod phases;
mod pursuit;

fn game() -> World {
    let mut w = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    w.configure_pve(true, false);
    w.join("first".into());
    w.teams.get_mut("p1").unwrap().player.plan.target = Some(ROOM);
    w
}

fn advance(w: &mut World, turns: usize) {
    for _ in 0..turns {
        w.advance(Default::default());
    }
}

#[test]
fn opt_in_test_only_and_no_retrofit_on_old_saves() {
    for profile in ["test", "short", "official"] {
        let mut w = World::new(Schedule::new(profile, 8).unwrap().on_shard(3).current(0), 0);
        let old = json!(w);
        assert!(old.get("resource_pve").is_none());
        w.configure_pve(false, false);
        assert!(w.room(ROOM).pve.is_none());
        w.configure_pve(false, true);
        assert_eq!(w.room(ROOM).pve.is_some(), profile == "test");
        let restored: World = serde_json::from_value(old).unwrap();
        assert!(restored.room(ROOM).pve.is_none());
    }
}

#[test]
fn real_loads_warn_then_one_guard_fights_the_escort_even_on_its_last_turn() {
    let mut w = game();
    advance(&mut w, 2);
    assert_eq!(w.actors["p1-gatherer"].cargo, 5);
    assert_eq!(w.actors["p1-scout"].cargo, 5);
    let warning = json!({"trigger":"resource_pressure","threshold":10,"spawnAtTick":4});
    let mut restored: World = serde_json::from_value(json!(w)).unwrap();
    for table in [&mut w, &mut restored] {
        for _ in 0..2 {
            assert_eq!(table.hall(ROOM, "p1")["pve"], warning);
            assert!(table.guards().next().is_none());
            advance(table, 1);
        }
        let id = table.guards().next().unwrap().id.clone();
        assert_eq!(table.actors["p1-guard"].hp, 100);
        assert_eq!(table.actors.len(), 3);
        assert_eq!(table.standings().len(), 1);
        assert_eq!(
            table.orders(&Default::default())["p1-guard"],
            Order::Attack(id)
        );
        advance(table, 1);
        // Both haulers escaped during the warning. Only their escort stayed.
        assert_eq!(table.guards().next().unwrap().hp, 55);
        assert_eq!(table.actors["p1-guard"].hp, 80);
        assert_eq!(table.teams["p1"].report.delivered, 20);
        let score = table.teams["p1"].player.score;
        advance(table, 2);
        assert!(table.guards().next().is_none());
        assert_eq!(table.actors["p1-guard"].hp, 40);
        let timeline = table.timeline("p1", Default::default());
        let last = timeline["frames"].as_array().unwrap().last().unwrap();
        assert_eq!(
            last["actors"][2]["pveHit"],
            json!({"source":"pve:5:0:4","damage":20})
        );
        assert!(last["actors"][0].get("pveHit").is_none());
        assert_eq!(table.teams["p1"].report.defeats, 0);
        assert_eq!(table.teams["p1"].player.score, score);
        assert!(
            !table.hall(ROOM, "p1")["events"]
                .to_string()
                .contains("pve:")
        );
    }
    assert_eq!(json!(w), json!(restored));
}

#[test]
fn strategic_radius_and_bridge_block_observation_and_fire_in_both_directions() {
    let mut w = game();
    advance(&mut w, 4);
    let target = w.guards().next().unwrap().id.clone();
    w.join("second".into());
    assert!(!w.state("p2").to_string().contains("pve"));
    let a = w.actors.get_mut("p1-guard").unwrap();
    while a.walk_to(Landing::Bridge) != "idle" {}
    assert!(!w.state("p1")["actors"].to_string().contains(&target));
    assert!(!w.hall(ROOM, "p1")["actors"].to_string().contains(&target));
    let hits = w.fight(&[("p1-guard".into(), Order::Attack(target))].into());
    assert_eq!(hits["p1-guard"], "cover");
    assert_eq!(w.guards().next().unwrap().hp, 80);
    assert_eq!(w.actors["p1-guard"].hp, 100);
}

#[test]
fn defeat_credit_counts_only_hp_actually_removed_by_each_side() {
    for (hp, expected) in [(10, 5), (16, 5), (31, 0)] {
        let mut w = game();
        advance(&mut w, 4);
        w.join("other".into());
        w.actors.get_mut("p2-scout").unwrap().room_id = ROOM;
        w.actors.get_mut("p1-guard").unwrap().hp = hp;
        w.fight(&[("p2-scout".into(), Order::Attack("p1-guard".into()))].into());
        assert_eq!(w.actors["p1-guard"].hp, 0);
        assert_eq!(w.teams["p2"].player.score, expected, "initial hp={hp}");
        assert_eq!(
            w.impacts.guard_hits().get("p1-guard").copied(),
            (hp > 15).then(|| ("pve:5:0:4", hp - 15))
        );
    }
}

#[test]
fn a_second_team_tower_and_guard_cannot_claim_overkill() {
    let mut w = game();
    advance(&mut w, 4);
    w.join("other".into());
    w.join("third".into());
    w.actors.get_mut("p1-guard").unwrap().hp = 19;
    w.actors.get_mut("p2-scout").unwrap().room_id = ROOM;
    w.actors.get_mut("p3-guard").unwrap().room_id = ROOM;
    let site = w.sites.get_mut(&ROOM).unwrap();
    site.tower = 100;
    site.owner = Some("p3".into());
    let orders = ["p2-scout", "p3-guard"].map(|id| (id.into(), Order::Attack("p1-guard".into())));
    w.fight(&orders.into());
    assert_eq!(w.teams["p2"].player.score, 5);
    assert_eq!(w.teams["p3"].player.score, 0);
    assert!(w.impacts.guard_hits().is_empty());
}

#[test]
fn cargo_lost_before_logistics_no_credit_for_a_minor_pvp_hit() {
    let mut w = game();
    advance(&mut w, 4);
    w.join("other".into());
    w.actors.get_mut("p2-scout").unwrap().room_id = ROOM;
    let a = w.actors.get_mut("p1-guard").unwrap();
    a.hp = 35;
    a.cargo = 5;
    let orders = [
        ("p2-scout".into(), Order::Attack("p1-guard".into())),
        ("p1-guard".into(), Order::Gather),
    ]
    .into();
    w.fight(&orders);
    w.act(orders);
    let a = &w.actors["p1-guard"];
    assert_eq!((a.hp, a.cargo, a.revive_at), (0, 0, Some(12)));
    assert_eq!(w.teams["p2"].player.score, 0);
}

#[test]
fn tower_fires_once_without_neutral_presence_blocking_ownership_or_income() {
    let mut w = game();
    advance(&mut w, 4);
    let guard = w.actors.get_mut("p1-guard").unwrap();
    guard.room_id = Hex(4, 0);
    w.sites.get_mut(&ROOM).unwrap().tower = 100;
    w.fight(&Default::default());
    assert_eq!(w.guards().next().unwrap().hp, 60);
    w.tick = 10;
    w.accrue();
    assert_eq!(w.teams["p1"].report.control_score, 5);
}

#[test]
fn only_actual_loads_count_and_cooldown_cannot_preload_the_next_guard() {
    let mut w = game();
    let safe = Hex(3, 0);
    w.teams.get_mut("p1").unwrap().player.plan.target = Some(safe);
    advance(&mut w, 5);
    assert_eq!(w.teams["p1"].report.delivered, 20);
    assert!(w.guards().next().is_none());
    let p = w.resource_pve.as_mut().unwrap();
    assert_eq!(p.resource.gathered, 0);
    p.harvested(5, ROOM, 9);
    assert!(p.resource.spawn_at.is_none());
    p.harvested(6, ROOM, 1);
    let spawn = p.resource.spawn_at.unwrap();
    p.harvested(7, ROOM, 20);
    p.advance(spawn, &w.season);
    let old = p.resource.guard.as_ref().unwrap().id.clone();
    p.advance(spawn + ACTIVE, &w.season);
    assert!(p.resource.guard.is_none());
    let ready = spawn + ACTIVE + COOLDOWN;
    p.harvested(ready - 1, ROOM, 20);
    assert!(p.resource.spawn_at.is_none());
    p.harvested(ready, ROOM, 10);
    p.advance(ready + 1 + WARNING, &w.season);
    assert_ne!(p.resource.guard.as_ref().unwrap().id, old);
    assert!(w.combatant(&old).is_none());
    let miss = w.fight(&[("p1-guard".into(), Order::Attack(old))].into());
    assert_eq!(miss["p1-guard"], "invalidTarget");
}
