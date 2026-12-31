use super::*;

const ROOM: Hex = Hex(1, 0);

fn battle(tick: u64, hp: u32) -> World {
    let mut w = arena(tick);
    w.join("other".into());
    w.join("witness".into());
    for owner in ["p1", "p2", "p3"] {
        publish(&mut w, owner, owner);
    }
    let site = w.sites.entry(ROOM).or_default();
    site.owner = Some("p1".into());
    site.tower = hp;
    w
}

fn repair() -> Value {
    json!([{"type":"repair","actorId":"p1-scout","buildingId":ROOM,"priority":1}])
}

#[test]
fn contention_blocks_claim_and_income_without_exposing_an_attacker() {
    let mut w = battle(9, 80);
    w.actors.get_mut("p1-scout").unwrap().room_id = ROOM;
    w.actors.get_mut("p2-guard").unwrap().room_id = ROOM;
    step(&mut w, json!([]), claim());
    let defender = latest(&w, "p1");
    let rows = &defender["facilityReceipts"];
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["reason"], "contested");
    assert_eq!(rows[0]["towerAfter"], 80);
    assert!(rows[0].get("actorId").is_none());
    let attacker = latest(&w, "p2");
    assert_eq!(attacker["actors"][2]["blockedReason"], "contested");
    assert!(attacker.get("facilityReceipts").is_none());
}

#[test]
fn recurring_skips_are_bounded_and_old_frames_still_decode() {
    let mut w = battle(9, 0);
    for n in 1..=20 {
        w.sites.entry(Hex(4 * n + 1, 0)).or_default().owner = Some("p1".into());
    }
    step(&mut w, json!([]), json!([]));
    let mut f = latest(&w, "p1");
    assert_eq!(f["incomeSkipsOmitted"], 5);
    assert_eq!(f["facilityReceipts"].as_array().unwrap().len(), 16);
    for key in ["incomeSkipsOmitted", "facilityReceipts"] {
        f.as_object_mut().unwrap().remove(key);
    }
    let restored: Frame = serde_json::from_value(f.clone()).unwrap();
    assert_eq!(json!(restored), f);
}

fn claim() -> Value {
    json!([{"type":"claim","actorId":"p2-guard","roomId":ROOM,"priority":1}])
}

#[test]
fn breach_is_not_a_capture_and_explains_missing_guarded_income() {
    let mut w = battle(8, 50);
    w.actors.get_mut("p2-guard").unwrap().room_id = ROOM;
    step(&mut w, json!([]), claim());
    let damage = latest(&w, "p1");
    assert_eq!(damage["facilityReceipts"][0]["reason"], "towerDamaged");
    assert_eq!(damage["facilityReceipts"][0]["towerAfter"], 25);
    step(&mut w, json!([]), claim());
    let f = latest(&w, "p1");
    assert_eq!(f["scoreDelta"], 0);
    let rows = &f["facilityReceipts"];
    assert_eq!(rows[0]["reason"], "towerDestroyed");
    assert_eq!(rows[1]["action"], "incomeSkipped");
    assert_eq!(rows[1]["tick"], 9);
    assert_eq!(rows[1]["reason"], "unguarded");
    assert_eq!(rows[1]["ownerAfter"], "p1");
    assert!(!rows.to_string().contains("p2"));
    assert_eq!(w.sites[&ROOM].owner.as_deref(), Some("p1"));
    assert_eq!(w.teams["p2"].report.captures, 0);
    w.actors.get_mut("p2-guard").unwrap().room_id = Hex(4, -4);
    w.actors.get_mut("p1-scout").unwrap().room_id = ROOM;
    w.tick = 19;
    step(&mut w, repair(), json!([]));
    let held = latest(&w, "p1");
    assert_eq!(held["actors"][0]["blockedReason"], "noDamagedTower");
    assert!(held.get("facilityReceipts").is_none());
    assert_eq!(held["scoreDelta"], 5);
}

#[test]
fn only_paid_repairs_emit_and_actual_hp_is_capped() {
    let mut w = battle(0, 90);
    w.actors.get_mut("p1-scout").unwrap().room_id = ROOM;
    w.teams.get_mut("p1").unwrap().player.materials = 1;
    step(&mut w, repair(), json!([]));
    let denied = latest(&w, "p1");
    assert_eq!(denied["actors"][0]["blockedReason"], "materials");
    assert!(denied.get("facilityReceipts").is_none());
    w.teams.get_mut("p1").unwrap().player.materials = 2;
    step(&mut w, repair(), json!([]));
    let frame = latest(&w, "p1");
    let row = &frame["facilityReceipts"][0];
    assert_eq!(row["action"], "repair");
    assert_eq!(row["spentMaterials"], 2);
    assert_eq!(row["towerBefore"], 90);
    assert_eq!(row["towerAfter"], 100);
    assert_eq!(w.teams["p1"].player.materials, 0);
    step(&mut w, repair(), json!([]));
    assert!(latest(&w, "p1").get("facilityReceipts").is_none());
}

#[test]
fn combat_prevents_repair_before_the_queue_runs() {
    let mut w = battle(0, 50);
    let scout = w.actors.get_mut("p1-scout").unwrap();
    scout.room_id = ROOM;
    scout.hp = 1;
    w.actors.get_mut("p2-guard").unwrap().room_id = ROOM;
    let materials = w.teams["p1"].player.materials;
    step(
        &mut w,
        repair(),
        json!([
            {"type":"attack","actorId":"p2-guard","targetId":"p1-scout","priority":1}
        ]),
    );
    let f = latest(&w, "p1");
    assert_eq!(f["actors"][0]["blockedReason"], "downedInCombat");
    assert!(f.get("facilityReceipts").is_none());
    assert_eq!(w.sites[&ROOM].tower, 50);
    assert_eq!(w.teams["p1"].player.materials, materials);
}

fn step(w: &mut World, defender: Value, attacker: Value) {
    w.advance(BTreeMap::from([
        ("p1".into(), decision(defender)),
        ("p2".into(), decision(attacker)),
        ("p3".into(), decision(json!([]))),
    ]));
}

#[test]
fn rotating_queue_can_raze_capture_and_rebuild_in_one_frame() {
    let mut w = battle(4, 15);
    for id in &w.teams["p2"].actors {
        w.actors.get_mut(id).unwrap().room_id = ROOM;
    }
    w.teams.get_mut("p2").unwrap().player.materials = 20;
    // Rotation starts at p2-guard, wrapping around to p2-gatherer last.
    step(
        &mut w,
        json!([]),
        json!([
            {"type":"build","actorId":"p2-gatherer","roomId":ROOM,"kind":"tower","priority":1},
            {"type":"claim","actorId":"p2-scout","roomId":ROOM,"priority":1},
            {"type":"claim","actorId":"p2-guard","roomId":ROOM,"priority":1}
        ]),
    );
    let rows = latest(&w, "p2")["facilityReceipts"].clone();
    assert_eq!(rows.as_array().unwrap().len(), 3);
    for (i, (actor, reason, before, after, spent)) in [
        ("p2-guard", "towerDestroyed", 15, 0, 0),
        ("p2-scout", "captured", 0, 0, 0),
        ("p2-gatherer", "built", 0, 100, 20),
    ]
    .into_iter()
    .enumerate()
    {
        let r = &rows[i];
        assert_eq!(r["actorId"], actor);
        assert_eq!(r["reason"], reason);
        assert_eq!(r["tick"], 4);
        assert_eq!(r["roomId"], json!(ROOM));
        assert_eq!(r["towerBefore"], before);
        assert_eq!(r["towerAfter"], after);
        assert_eq!(r["spentMaterials"], spent);
    }
    assert_eq!(rows[0]["ownerAfter"], "p1");
    assert_eq!(rows[1]["ownerBefore"], "p1");
    assert_eq!(rows[1]["ownerAfter"], "p2");
    assert_eq!(w.sites[&ROOM].tower, 100);
    assert_eq!(w.teams["p2"].player.materials, 0);
    let lost = latest(&w, "p1")["facilityReceipts"].clone();
    assert_eq!(lost.as_array().unwrap().len(), 2);
    assert!(!lost.to_string().contains("p2"));
    assert!(lost[1].get("ownerAfter").is_none());
    assert!(latest(&w, "p3").get("facilityReceipts").is_none());
    let restored: World = serde_json::from_value(json!(w)).unwrap();
    assert_eq!(latest(&restored, "p2")["facilityReceipts"], rows);
}
