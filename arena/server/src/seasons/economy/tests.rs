use super::*;
use crate::seasons::{orders::Order, schedule::Schedule, world::Plan};

const HOME: Hex = Hex(4, 0);
const MINE: Hex = Hex(5, 0);
const SHELF: Hex = Hex(4, 1);
const READER: &str = "p1-scout";
const CARRIER: &str = "p1-gatherer";

fn arena() -> World {
    let mut w = World::new(Schedule::new("test", 16).unwrap().current(0), 0);
    w.join("one".into());
    w.join("two".into());
    w
}

fn act(w: &mut World, actor: &str, action: Order) {
    w.act(BTreeMap::from([(actor.to_owned(), action)]));
}

fn ship(w: &mut World) {
    act(w, CARRIER, Order::Move(MINE));
    act(w, CARRIER, Order::Gather);
    act(w, CARRIER, Order::Move(HOME));
    act(w, CARRIER, Order::Deliver);
}

fn load_and_claim(w: &mut World) {
    act(w, READER, Order::Move(MINE));
    act(w, READER, Order::Gather);
    act(w, READER, Order::Move(SHELF));
    act(w, READER, Order::Claim);
}

fn study(w: &mut World, tech: Tech) -> Value {
    act(w, READER, Order::Study(SHELF, tech));
    w.state("p1")["economy"].clone()
}

#[test]
fn needs_two_real_trips_and_control_before_atomic_payment() {
    let mut w = arena();
    let trial = |w: &mut World| study(w, Tech::Logistics);
    assert_eq!(trial(&mut w)["lastStudy"]["blockedReason"], "notAtShelf");
    load_and_claim(&mut w);
    assert_eq!(trial(&mut w)["lastStudy"]["blockedReason"], "supplies");
    ship(&mut w);
    assert_eq!(trial(&mut w)["lastStudy"]["blockedReason"], "compute");
    w.actors.get_mut("p2-guard").unwrap().room_id = SHELF;
    w.tick = 10;
    w.accrue();
    let blocked = trial(&mut w);
    assert_eq!(blocked["lastStudy"]["blockedReason"], "contested");
    assert_eq!(blocked["lastStudy"]["spent"], json!(Cost::default()));
    assert_eq!(blocked["memeFlow"], 0);
    assert_eq!(blocked["supplies"], 1);
    assert_eq!(blocked["compute"], 1);
    assert_eq!(w.actors[READER].cargo, 5);
    w.actors.get_mut("p2-guard").unwrap().room_id = Hex(4, -4);
    assert_eq!(trial(&mut w)["lastStudy"]["blockedReason"], "memeFlow");
    w.tick = 20;
    w.accrue();
    let done = trial(&mut w);
    assert_eq!(
        done["lastStudy"]["spent"],
        json!({
            "cargo":5, "supplies":1, "compute":1, "memeFlow":1
        })
    );
    assert_eq!(done["tech"]["logistics"], 1);
    assert_eq!(done["materials"], 17);
    assert_eq!(done["compute"], 1);
    assert_eq!(done["memeFlow"], 0);
    assert_eq!(done["supplies"], 0);
    assert_eq!(done["catalogScore"], 10);
    assert_eq!(w.teams["p1"].player.score, 20);
    assert_eq!(w.report_for("p1")["breakdown"]["objective"], 5);
    assert_eq!(w.actors[READER].cargo, 0);
    for id in &w.teams["p1"].actors {
        assert_eq!(w.actors[id].cargo_capacity, 15);
    }
    assert_eq!(trial(&mut w)["lastStudy"]["blockedReason"], "cargo");
    assert_eq!(w.teams["p2"].economy.level(Tech::Logistics), 0);
    assert!(w.state("p2")["economy"]["lastStudy"].is_null());
}

#[test]
fn lethal_interception_destroys_cargo_before_study() {
    let mut w = arena();
    ship(&mut w);
    load_and_claim(&mut w);
    w.tick = 10;
    w.accrue();
    let before = w.teams["p1"].economy_view();
    w.actors.get_mut(READER).unwrap().hp = 20;
    w.actors.get_mut("p2-guard").unwrap().room_id = SHELF;
    let orders = BTreeMap::from([
        ("p2-guard".into(), Order::Attack(READER.into())),
        (READER.into(), Order::Study(SHELF, Tech::Combat)),
    ]);
    w.fight(&orders);
    w.act(orders);
    assert_eq!(w.actors[READER].hp, 0);
    assert_eq!(w.actors[READER].cargo, 0);
    assert_eq!(w.teams["p1"].economy_view(), before);
}

#[test]
fn preset_can_finish_three_levels_and_resume_across_save() {
    let mut w = arena();
    w.teams.get_mut("p1").unwrap().player.plan = serde_json::from_value(json!({
        "preset":"gather", "study":"logistics"
    }))
    .unwrap();
    for _ in 0..15 {
        w.advance(BTreeMap::new());
    }
    assert_eq!(w.teams["p1"].economy.level(Tech::Logistics), 1);
    let mut restored: World = serde_json::from_slice(&serde_json::to_vec(&w).unwrap()).unwrap();
    for _ in 0..60 {
        w.advance(BTreeMap::new());
        restored.advance(BTreeMap::new());
    }
    assert_eq!(json!(w), json!(restored));
    assert_eq!(w.actors[READER].cargo_capacity, 25);
    let view = w.teams["p1"].economy_view();
    assert_eq!(view["tech"]["logistics"], 3);
    assert!(view["costs"]["logistics"].is_null());
    assert_eq!(view["lastStudy"]["spent"]["memeFlow"], 3);
    w.actors.get_mut(READER).unwrap().room_id = SHELF;
    assert_eq!(
        study(&mut w, Tech::Logistics)["lastStudy"]["blockedReason"],
        "maxLevel"
    );
}

#[test]
fn old_saves_do_not_mint_retroactive_supplies_or_change_legacy_plans() {
    let mut w = arena();
    ship(&mut w);
    let mut old = json!(w);
    for team in old["teams"].as_object_mut().unwrap().values_mut() {
        team.as_object_mut().unwrap().remove("economy");
    }
    let restored: World = serde_json::from_value(old).unwrap();
    let team = &restored.teams["p1"];
    assert_eq!(team.economy_view()["supplies"], 0);
    assert_eq!(team.player.materials, 17);
    assert_eq!(
        json!(team.player.plan),
        json!({"preset":"gather","target":null})
    );
    assert!(serde_json::from_value::<Plan>(json!({"preset":"gather","study":"unknown"})).is_err());
}

#[test]
fn scout_delivers_the_previous_load_on_reassignment_but_keeps_an_active_trip_on_reload() {
    let mut w = arena();
    act(&mut w, READER, Order::Move(MINE));
    act(&mut w, READER, Order::Gather);
    w.teams.get_mut("p1").unwrap().player.plan.study = Some(Tech::Logistics);
    let next = |world: &World| world.orders(&BTreeMap::new()).remove(READER).unwrap();
    assert_eq!(next(&w), Order::Move(HOME));
    act(&mut w, READER, Order::Move(HOME));
    assert_eq!(next(&w), Order::Deliver);
    act(&mut w, READER, Order::Deliver);
    assert_eq!(w.teams["p1"].report.delivered, 5);
    act(&mut w, READER, Order::Move(MINE));
    let load = next(&w);
    assert_eq!(load, Order::LoadForStudy(SHELF, Tech::Logistics));
    act(&mut w, READER, load);
    let mut w: World = serde_json::from_value(json!(w)).unwrap();
    assert_eq!(next(&w), Order::Move(SHELF));
    w.teams.get_mut("p1").unwrap().player.plan.study = Some(Tech::Combat);
    assert_eq!(next(&w), Order::Move(HOME));
    w.teams.get_mut("p1").unwrap().player.plan.study = None;
    assert_eq!(next(&w), Order::Move(HOME));
}

fn trained(tech: Tech) -> World {
    let mut w = arena();
    ship(&mut w);
    load_and_claim(&mut w);
    w.tick = 10;
    w.accrue();
    let view = study(&mut w, tech);
    assert_eq!(view["lastStudy"]["level"], 1);
    w
}

#[test]
fn trained_tactics_change_real_hits_and_paid_repairs() {
    let mut w = trained(Tech::Combat);
    w.actors.get_mut("p2-scout").unwrap().room_id = SHELF;
    w.fight(&BTreeMap::from([
        (READER.into(), Order::Attack("p2-scout".into())),
        ("p2-scout".into(), Order::Attack(READER.into())),
    ]));
    assert_eq!(w.actors["p2-scout"].hp, 83);
    assert_eq!(w.actors[READER].hp, 85);

    let mut w = trained(Tech::Construction);
    w.sites.get_mut(&SHELF).unwrap().tower = 50;
    act(&mut w, READER, Order::Repair);
    assert_eq!(w.room(SHELF).tower, 85);
    assert_eq!(w.teams["p1"].player.materials, 15);
    w.tick = 20;
    w.accrue();
    assert_eq!(w.teams["p1"].economy.compute, 2);
}

#[test]
fn frontline_support_costs_supplies_and_only_boosts_when_funded() {
    let mut w = trained(Tech::Chant);
    w.actors.get_mut(READER).unwrap().hp = 60;
    w.recover();
    assert_eq!(w.actors[READER].hp, 60);
    ship(&mut w);
    w.tick = 20;
    w.recover();
    assert_eq!(w.actors[READER].hp, 65);
    assert_eq!(w.teams["p1"].economy.supplies, 0);
    w.accrue();
    ship(&mut w);
    w.tick = 30;
    w.recover();
    assert_eq!(w.actors[READER].hp, 75);
    assert_eq!(w.teams["p1"].economy.compute, 0);
    assert_eq!(w.teams["p1"].economy.supplies, 0);
}

#[test]
fn core_and_shelf_bonus_count_once_and_do_not_leak_into_standings() {
    let mut w = trained(Tech::Catalog);
    w.actors.get_mut(CARRIER).unwrap().room_id = SHELF;
    w.tick = 400;
    w.actors.get_mut(READER).unwrap().room_id = Hex::default();
    act(&mut w, READER, Order::Claim);
    w.accrue();
    let view = w.state("p1");
    assert_eq!(view["economy"]["memeFlow"], 4);
    // First 10 points, then 10+2 for the shelf and 50+2 for the core.
    assert_eq!(view["economy"]["catalogScore"], 74);
    // Delivery +5; the income at clock 400 belongs to decision tick 399 (+10 shelf).
    assert_eq!(view["player"]["score"], 94);
    assert_eq!(view["standings"][0]["score"], 94);
    assert_eq!(view["objectives"][1]["completedAtTick"], 399);
    assert_eq!(view["objectives"][2]["progress"], 0);
    assert!(view["standings"][0].get("economy").is_none());
}

#[test]
fn guarded_objectives_only_advance_on_paid_income_including_catalog_tech() {
    let mut w = trained(Tech::Catalog);
    w.actors.get_mut(READER).unwrap().room_id = HOME;
    w.tick = 210;
    w.accrue();
    assert_eq!(w.state("p1")["objectives"][1]["progress"], 0);
    w.sites.get_mut(&SHELF).unwrap().tower = 25;
    w.actors.get_mut("p2-guard").unwrap().room_id = SHELF;
    w.tick = 220;
    w.accrue();
    assert_eq!(w.state("p1")["objectives"][1]["progress"], 0);
    w.actors.get_mut("p2-guard").unwrap().room_id = Hex(4, -4);
    for tick in [230, 240] {
        w.tick = tick;
        w.accrue();
    }
    let card = w.report_for("p1");
    let phase = &card["scoreLedger"]["byPhase"]["expansion"];
    assert_eq!(phase["catalog"], 24);
    assert_eq!(phase["objective"], 10);
    assert_eq!(card["objectives"][1]["completedAtTick"], 229);
    let events = card["scoreLedger"]["events"].as_array().unwrap();
    assert_eq!(events.last().unwrap()["catalogSplit"]["shelf"], 12);
}

#[test]
fn split_deliveries_never_round_up_and_reserves_are_bounded() {
    let mut economy = Economy::default();
    economy.deposit(3);
    economy.deposit(1);
    assert_eq!(economy.supplies, 0);
    economy.deposit(1);
    assert_eq!(economy.supplies, 1);
    for _ in 0..100 {
        economy.deposit(10);
        economy.income(5, 5);
    }
    assert_eq!(
        (economy.supplies, economy.compute, economy.meme_flow),
        (CAP, CAP, CAP)
    );
}

#[test]
fn income_needs_a_garrison_or_tower_and_an_enemy_can_cut_it_off() {
    let mut w = arena();
    load_and_claim(&mut w);
    act(&mut w, READER, Order::Move(HOME));
    let step = |w: &mut World| {
        w.tick += 10;
        w.accrue();
        let team = &w.teams["p1"];
        (team.report.control_score, team.economy.meme_flow)
    };
    assert_eq!(step(&mut w), (0, 0));
    assert_eq!(w.room(SHELF).owner, Some("p1"));
    w.sites.get_mut(&SHELF).unwrap().tower = 25;
    assert_eq!(step(&mut w), (10, 1));
    w.actors.get_mut("p2-guard").unwrap().room_id = SHELF;
    assert_eq!(step(&mut w), (10, 1));
    w.actors.get_mut("p2-guard").unwrap().hp = 0;
    assert_eq!(step(&mut w), (20, 2));
    w.sites.get_mut(&SHELF).unwrap().tower = 0;
    assert_eq!(step(&mut w), (20, 2));
    let mut old = json!(w);
    old["season"].as_object_mut().unwrap().remove("control");
    let mut previous: World = serde_json::from_value(old).unwrap();
    assert_eq!(step(&mut previous), (30, 3));
}
