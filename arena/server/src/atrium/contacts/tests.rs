use super::*;
use crate::atrium::trace;
use ContactKind::*;

fn p(x: i64, y: i64, z: i64) -> Point {
    Point { x, y, z }
}

#[test]
fn exact_plate_entries_survive_outside_endpoints_and_half_open_edges() {
    for (x, y, from, to, z, surface) in [
        (8000, 15000, 6200, -1, 5000, Surface::Floor(1)),
        (8000, 15000, 8800, 17000, 9800, Surface::Floor(2)),
        (18000, 15999, 4200, 5100, 4800, Surface::Bridge),
        (4500, 13001, 2200, 500, 1501, Surface::Stair(0)),
        (31500, 13001, 5600, 7000, 6301, Surface::Stair(1)),
    ] {
        let (a, b) = (p(x, y, from), p(x, y, to));
        let hit = first_contact(a, b, None, &[]).unwrap();
        assert_eq!((hit.kind, hit.surface), (Solid, Some(surface)));
        assert_eq!(hit.point, p(x, y, z));
        if !inside(b) {
            assert_eq!(trace(a, b, Channel::Projectile), Err(Block::Outside));
        }
    }
    let a = p(18000, 16000, 4200);
    assert!(first_contact(a, p(18000, 16000, 5100), None, &[]).is_none());
}

#[test]
fn vent_filters_and_wall_are_solid_without_a_walk_surface() {
    let a = p(28000, 3200, 1600);
    let b = p(28000, 3200, 6600);
    assert!(trace(a, b, Channel::Sight).is_ok());
    for (from, to, point) in [
        (a, b, p(28000, 3200, 4800)),
        (p(28000, 4100, 11600), b, p(28000, 3812, 10000)),
        (
            p(26000, 4000, 2000),
            p(28000, 4000, 2000),
            p(26900, 4000, 2000),
        ),
    ] {
        let hit = first_contact(from, to, None, &[]).unwrap();
        assert_eq!((hit.kind, hit.surface, hit.point), (Solid, None, point));
    }
}

#[test]
fn body_order_is_geometric_then_by_full_id_not_slice_order() {
    let (a, b) = (p(12000, 10000, 1600), p(16000, 10000, 1600));
    let mut bodies = [
        ("a", p(15300, 10000, 0)),
        ("pve:5:0:9", p(13300, 10300, 0)),
        ("pve:5:0:11", p(13300, 9700, 0)),
    ];
    for _ in 0..2 {
        let hit = first_contact(a, b, None, &bodies).unwrap();
        assert_eq!(hit.kind, Pve("pve:5:0:11"));
        assert_eq!(hit.at, Fraction { num: 1, den: 4 });
        assert_eq!(hit.point, p(13000, 10000, 1600));
        bodies.reverse();
    }
}

#[test]
fn endpoint_start_and_outside_ties_use_original_parameters() {
    let a = p(35000, 12000, 1500);
    let end = p(35500, 12000, 1500);
    let bodies = [("guard", p(35800, 12000, 0))];
    assert_eq!(
        first_contact(a, end, None, &bodies).unwrap().at,
        Fraction::ONE
    );
    assert_eq!(
        first_contact(end, end, None, &bodies).unwrap().at,
        Fraction::ZERO
    );
    // The low X face is inside the hall. A closed box grazed exactly
    // as the ray leaves must not steal the room exit.
    let b = p(-1000, 14000, 1500);
    let tie = [("guard", p(200, 13300, 0))];
    let hit = first_contact(p(1000, 12000, 1500), b, None, &tie).unwrap();
    assert_eq!(hit.kind, Outside);
    assert_eq!(hit.point, p(0, 13000, 1500));
    assert_eq!(hit.at, Fraction { num: 1, den: 2 });
}

#[test]
fn a_plate_beats_the_body_touching_its_underside() {
    let from = p(18000, 15000, 4000);
    let to = p(18000, 15000, 5600);
    let hit = first_contact(from, to, None, &[("body", p(18000, 15000, 4800))]).unwrap();
    assert_eq!(hit.kind, Solid);
    assert_eq!(hit.surface, Some(Surface::Bridge));
    assert_eq!(hit.at, Fraction { num: 1, den: 2 });
}
