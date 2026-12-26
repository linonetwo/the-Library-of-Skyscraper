use super::*;
use crate::Mode;

fn example(s: &Session) -> Shelf {
    Shelf::new(
        s,
        Page {
            key: "7·水 / β".into(),
            effect_id: "water-1".into(),
        },
        Rules {
            shelf_id: "room-0-shelf-2".into(),
            reach_milli: 1000,
            experiment_cost: 3,
            lifetime_ticks: 5,
        },
    )
}

fn prepare(s: &mut Session, team: &str, cargo: u32) {
    let (e, _) = s.owned_actor(team, &format!("{team}-scout")).unwrap();
    let mut actor = s.world.get_mut::<Actor>(e).unwrap();
    actor.world_position = Position { x: -2., y: -2. };
    actor.cargo = cargo;
}

#[test]
fn experiment_spends_carried_materials_only_once() {
    let mut s = Session::new("shelf".into(), Mode::Training, 42);
    s.join("a".into()).unwrap();
    let mut shelf = example(&s);
    let stock = s.players["p1"].materials;
    let id = "p1-scout";
    assert_eq!(shelf.scan(&mut s, "p1", id).unwrap_err(), "out of reach");
    prepare(&mut s, "p1", 2);
    assert_eq!(shelf.identify(&mut s, "p1", id).unwrap_err(), "scan first");
    let page = shelf.scan(&mut s, "p1", id).unwrap();
    assert_eq!(page.key, "7·水 / β");
    assert_eq!(
        shelf.identify(&mut s, "p1", id).unwrap_err(),
        "actor already acted this tick"
    );
    s.advance();
    assert_eq!(
        shelf.identify(&mut s, "p1", id).unwrap_err(),
        "insufficient cargo"
    );
    assert_eq!(s.owned_actor("p1", id).unwrap().1.cargo, 2);
    assert_eq!(shelf.remaining_ticks(&s, "p1", &page), None);
    prepare(&mut s, "p1", 7);
    assert_eq!(
        shelf.identify(&mut s, "p1", id).unwrap(),
        Receipt {
            tick: 1,
            cargo_before: 7,
            cargo_after: 4
        }
    );
    s.advance();
    assert_eq!(
        shelf.identify(&mut s, "p1", id).unwrap_err(),
        "already identified"
    );
    assert_eq!(s.owned_actor("p1", id).unwrap().1.cargo, 4);
    assert_eq!(s.players["p1"].materials, stock);
}

#[test]
fn late_scan_and_copy_share_age_but_not_team_knowledge() {
    let mut s = Session::new("shelf".into(), Mode::Online, 42);
    s.join("a".into()).unwrap();
    s.join("b".into()).unwrap();
    prepare(&mut s, "p1", 3);
    prepare(&mut s, "p2", 3);
    s.advance();
    let mut shelf = example(&s);
    let page = shelf.scan(&mut s, "p1", "p1-scout").unwrap();
    s.advance();
    shelf.identify(&mut s, "p1", "p1-scout").unwrap();
    assert_eq!(shelf.remaining_ticks(&s, "p1", &page), Some(4));
    let other_effect = Page {
        effect_id: "water-2".into(),
        ..page.clone()
    };
    assert_eq!(shelf.remaining_ticks(&s, "p1", &other_effect), None);
    s.advance();
    let copy = page.clone();
    assert_eq!(shelf.remaining_ticks(&s, "p2", &copy), None);
    assert_eq!(shelf.scan(&mut s, "p2", "p2-scout").unwrap(), page);
    assert_eq!(shelf.remaining_ticks(&s, "p2", &copy), None);
    s.advance();
    shelf.identify(&mut s, "p2", "p2-scout").unwrap();
    assert_eq!(shelf.remaining_ticks(&s, "p2", &copy), Some(2));
    assert_eq!(shelf.remaining_ticks(&s, "p1", &page), Some(2));
    for expected in [1, 0, 0] {
        s.advance();
        assert_eq!(shelf.remaining_ticks(&s, "p1", &copy), Some(expected));
        assert_eq!(shelf.remaining_ticks(&s, "p2", &page), Some(expected));
    }
}
