use super::*;

fn guarding_warehouse() -> Session {
    let mut s = game(Mode::Online);
    s.tick = 4;
    place(&mut s, "p1-guard", "room-3", -9.4, 8.);
    s.command(
        "p1",
        Command::Capture {
            actor_id: "p1-guard".into(),
        },
    )
    .unwrap();
    for b in &mut s.buildings {
        b.hp = if b.id == "p1-drill-warehouse" { 95 } else { 1 };
    }
    s
}

#[test]
fn guard_prefab_prioritizes_damage_and_waits_silently_between_repairs() {
    let mut s = guarding_warehouse();
    s.enemies.clear();
    let mut other = s
        .buildings
        .iter()
        .find(|b| b.id == "p1-drill-warehouse")
        .unwrap()
        .clone();
    other.id = "another-warehouse".into();
    other.hp = 97;
    s.buildings.push(other);
    let stock = s.players["p1"].materials;
    s.run_guard_repairs();
    assert_eq!(result(&s).target_id, "p1-drill-warehouse");
    assert_eq!(result(&s).values.hp_after, Some(99));
    let recorded = s.recorded_operation_index();
    for tick in 4..8 {
        s.tick = tick;
        s.run_guard_repairs();
        assert_eq!(s.recorded_operation_index(), recorded);
    }
    s.tick = 8;
    s.run_guard_repairs();
    assert_eq!(result(&s).target_id, "another-warehouse");
    assert_eq!(result(&s).values.hp_after, Some(100));
    assert_eq!(s.players["p1"].materials, stock - 2);
    assert_eq!(actor(&mut s, "p1-guard").task.unwrap().kind, "guard");
}

#[test]
fn guard_prefab_yields_to_threats_orders_scripts_and_material_limits() {
    for blocker in ["combat", "focus", "acted", "script", "no-stock", "retreat"] {
        let mut s = guarding_warehouse();
        if blocker != "combat" {
            s.enemies.clear();
        }
        match blocker {
            "focus" => {
                s.tactics
                    .as_mut()
                    .unwrap()
                    .actor_states
                    .get_mut("p1-guard")
                    .unwrap()
                    .attack_target_id = Some("manual-target".into());
            }
            "acted" => {
                s.manual_actions.insert("p1-guard".into(), s.tick);
            }
            "script" => {
                s.players.get_mut("p1").unwrap().script = Some(ScriptMetadata {
                    source_hash: "active".into(),
                    entry: "main.ts".into(),
                    published_at_tick: 4,
                });
            }
            "no-stock" => s.players.get_mut("p1").unwrap().materials = 0,
            "retreat" => s.players.get_mut("p1").unwrap().rule.retreat_hp = 100,
            _ => {}
        }
        let before = s.recorded_operation_index();
        s.run_guard_repairs();
        assert_eq!(s.recorded_operation_index(), before, "{blocker}");
    }
}

#[test]
fn last_material_and_last_hp_resolve_atomically_in_command_order() {
    for hp in [70, 99] {
        let mut s = game(Mode::Training);
        s.tick = 4;
        let target = s
            .buildings
            .iter()
            .position(|b| b.id == "p1-drill-warehouse")
            .unwrap();
        s.buildings[target].hp = hp;
        s.players.get_mut("p1").unwrap().materials = 1;
        place(&mut s, "p1-scout", "room-3", -9.4, 8.);
        place(&mut s, "p1-guard", "room-3", -9.3, 8.);
        repair(&mut s, "p1-scout", "p1-drill-warehouse");
        assert_eq!(s.players["p1"].materials, 0);
        assert_eq!(s.buildings[target].hp, (hp + 4).min(100));
        assert_eq!(result(&s).values.materials_before, Some(1));
        assert_eq!(result(&s).values.materials_after, Some(0));
        let healed = s.buildings[target].hp;
        repair(&mut s, "p1-guard", "p1-drill-warehouse");
        assert_eq!(
            result(&s).reason_code.as_deref(),
            Some(if hp == 99 {
                "building-full"
            } else {
                "insufficient-materials"
            })
        );
        assert_eq!(s.buildings[target].hp, healed);
        assert_eq!(s.players["p1"].materials, 0);
    }
}
#[test]
fn approach_and_cooldown_keep_cost_and_hp_unchanged_until_repair() {
    let mut s = game(Mode::Training);
    s.tick = 4;
    let b = s
        .buildings
        .iter()
        .position(|b| b.id == "p1-drill-warehouse")
        .unwrap();
    s.buildings[b].hp = 70;
    place(&mut s, "p1-scout", "room-3", -8., 5.1);
    let start = actor(&mut s, "p1-scout").world_position;
    let stock = s.players["p1"].materials;
    repair(&mut s, "p1-scout", "p1-drill-warehouse");
    assert_eq!(result(&s).phase, TacticalPhase::Approaching);
    assert!(crate::travel::distance(start, actor(&mut s, "p1-scout").world_position) <= 750);
    assert_eq!(s.players["p1"].materials, stock);
    assert_eq!(s.buildings[b].hp, 70);
    assert_eq!(
        s.tactics.as_ref().unwrap().actor_states["p1-scout"].last_repair_tick,
        None
    );
    place(&mut s, "p1-scout", "room-3", -9.4, 8.);
    s.tick = 5;
    repair(&mut s, "p1-scout", "p1-drill-warehouse");
    assert_eq!(s.buildings[b].hp, 74);
    s.tick = 6;
    repair(&mut s, "p1-scout", "p1-drill-warehouse");
    assert_eq!(result(&s).reason_code.as_deref(), Some("repair-cooldown"));
    assert_eq!(s.buildings[b].hp, 74);
    assert_eq!(s.players["p1"].materials, stock - 1);
}
#[test]
fn foreign_destroyed_incomplete_full_and_no_stock_never_change_numbers() {
    for reason in [
        "building-not-owned",
        "building-destroyed",
        "building-incomplete",
        "building-full",
        "insufficient-materials",
    ] {
        let mut s = game(Mode::Online);
        s.tick = 4;
        place(&mut s, "p1-scout", "room-3", -9.4, 8.);
        let i = s
            .buildings
            .iter()
            .position(|b| b.id == "p1-drill-warehouse")
            .unwrap();
        s.buildings[i].hp = 70;
        match reason {
            "building-not-owned" => s.buildings[i].owner = "p2".into(),
            "building-destroyed" => s.buildings[i].hp = 0,
            "building-incomplete" => s.buildings[i].required_ticks = 16,
            "building-full" => s.buildings[i].hp = 100,
            _ => s.players.get_mut("p1").unwrap().materials = 0,
        }
        let before = (s.buildings[i].hp, s.players["p1"].materials);
        repair(&mut s, "p1-scout", "p1-drill-warehouse");
        assert_eq!(result(&s).reason_code.as_deref(), Some(reason));
        assert_eq!((s.buildings[i].hp, s.players["p1"].materials), before);
    }
}
