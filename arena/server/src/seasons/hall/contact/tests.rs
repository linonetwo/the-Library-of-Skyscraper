use super::*;
use crate::seasons::schedule::Schedule;
use atrium::{Channel, ContactKind::*, Surface};

const ROOM: Hex = Hex(5, 0);
const MUZZLE: Point = p(17400, 15600, 6600);

const fn p(x: i64, y: i64, z: i64) -> Point {
    Point { x, y, z }
}

fn world() -> World {
    World::new(Schedule::new("test", 8).unwrap().current(0), 0)
}

#[test]
fn boolean_lines_keep_the_original_outside_guard() {
    let w = world();
    for far in [p(i64::MIN, 0, i64::MAX), p(36000, 0, 6600)] {
        for channel in [Channel::Sight, Channel::Walk, Channel::Projectile] {
            assert!(!w.clear_line(ROOM, MUZZLE, far, channel));
            assert!(!w.clear_line(ROOM, far, MUZZLE, channel));
        }
    }
}

#[test]
fn through_well_uses_the_next_snapshot_without_bending_the_second_leg() {
    let w = world();
    let id = "pve:5:0:4";
    let bodies = [(id, p(19200, 18000, 0))];
    let mid = p(18634, 17246, 3171);
    let end = p(19868, 18892, -258);
    assert_eq!(w.first_contact(ROOM, MUZZLE, mid, &bodies), None);
    assert!(w.clear_line(ROOM, MUZZLE, mid, Channel::Projectile));
    let hit = w.first_contact(ROOM, mid, end, &bodies).unwrap();
    assert_eq!(
        hit.at,
        Fraction {
            num: 1371,
            den: 3429
        }
    );
    assert_eq!(hit.kind, Pve(id));
    assert_eq!(hit.surface, None);
    assert_eq!(hit.point, p(19127, 17904, 1800));
    let moved = [(id, p(18200, 18000, 0))];
    let miss = w.first_contact(ROOM, mid, end, &moved).unwrap();
    assert_eq!(miss.kind, Outside);
    assert_eq!(
        miss.at,
        Fraction {
            num: 3171,
            den: 3429
        }
    );
    assert_eq!(miss.point, p(19775, 18768, 0));
}

#[test]
fn bridge_top_wins_before_the_guard_below() {
    let w = world();
    let bodies = [("pve:5:0:4", p(19200, 15000, 0))];
    let end = p(18746, 15152, 2861);
    let hit = w.first_contact(ROOM, MUZZLE, end, &bodies).unwrap();
    assert_eq!(
        hit.at,
        Fraction {
            num: 1600,
            den: 3739
        }
    );
    assert_eq!(hit.kind, Solid);
    assert_eq!(hit.surface, Some(Surface::Bridge));
    assert_eq!(hit.point, p(17976, 15408, 5000));
    assert!(!w.clear_line(ROOM, MUZZLE, end, Channel::Projectile));
}

#[test]
fn cover_is_bidirectional_beats_a_tied_body_but_not_a_nearer_one() {
    let w = world();
    let (a, b) = (p(8000, 21000, 6600), p(11000, 21000, 6600));
    for (from, to, x) in [(a, b, 8700), (b, a, 9800)] {
        let entry = w.first_contact(ROOM, from, to, &[]).unwrap();
        assert_eq!(entry.kind, Cover);
        assert_eq!(entry.point, p(x, 21000, 6600));
        assert!(!w.clear_line(ROOM, from, to, Channel::Sight));
    }
    for (x, kind) in [(9000, Cover), (8999, Pve("first"))] {
        let bodies = [("first", p(x, 21000, 5000))];
        assert_eq!(w.first_contact(ROOM, a, b, &bodies).unwrap().kind, kind);
    }
    let mut legacy = world();
    legacy.layout = crate::seasons::hall::Layout::legacy();
    assert_eq!(legacy.first_contact(ROOM, a, b, &[]), None);
}
