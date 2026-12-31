use super::*;

fn launched() -> World {
    let mut w = arrange(18000);
    fire(&mut w);
    wait(&mut w);
    wait(&mut w);
    w
}

#[test]
fn two_flights_share_the_last_sixteen_hp_in_cast_order() {
    let mut w = launched();
    let a = w.actors.get_mut("p2-guard").unwrap();
    a.room_id = HALL;
    for _ in 0..48 {
        a.walk_to(Landing::Bridge);
    }
    let mut save = json!(w);
    save["resource_pve"]["guard"]["hp"] = json!(16);
    let flights = save["bolts"]["active"].as_array_mut().unwrap();
    let mut second = flights[0].clone();
    second["cast"]["actor"] = json!("p2-guard");
    flights.insert(0, second);
    let mut w: World = serde_json::from_value(save).unwrap();
    wait(&mut w);
    wait(&mut w);
    assert_eq!(health(&w), 0);
    assert_eq!(w.bolt_receipts("p1", 8)[0]["damage"], 12);
    assert_eq!(w.bolt_receipts("p2", 8)[0]["damage"], 4);
}

#[test]
fn a_departed_archer_can_still_hit_but_loses_the_contact_report() {
    let mut w = launched();
    // The default home also supplies a two-room strategic view of HALL.
    let home = Hex(-4, 0);
    w.teams.get_mut("p1").unwrap().player.home = home;
    for id in &w.teams["p1"].actors {
        w.actors.get_mut(id).unwrap().room_id = home;
    }
    assert!(!w.visible("p1").contains(&HALL));
    wait(&mut w);
    wait(&mut w);
    assert_eq!(health(&w), 68);
    assert!(w.bolt_receipts("p1", 8).is_empty());
}
