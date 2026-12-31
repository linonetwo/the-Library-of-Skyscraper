use super::*;
use Channel::{Projectile, Sight, Walk};

fn p(x: i64, y: i64, z: i64) -> Point3Milli {
    Point3Milli { x, y, z }
}

fn both(a: Point3Milli, b: Point3Milli, channel: Channel, expected: Result<(), Block>) {
    assert_eq!(trace(a, b, channel), expected);
    assert_eq!(trace(b, a, channel), expected);
}

#[test]
fn eyes_on_upper_balcony_and_ground_see_across_two_storeys() {
    // At F2 the ray has already passed the west lip of the opening.
    let balcony = p(9_500, 11_000, 11_600);
    let lower = p(18_000, 11_000, 1_600);
    for channel in [Sight, Projectile] {
        both(lower, balcony, channel, Ok(()));
        both(lower, p(18_000, 11_000, 11_600), channel, Ok(()));
        both(
            p(8_000, 11_000, 1_600),
            p(8_000, 11_000, 6_600),
            channel,
            Err(Block::Solid(Surface::Floor(1))),
        );
    }
    assert_eq!(support_at(p(18_000, 11_000, 5_000)), None);
    assert_eq!(support_at(p(18_000, 11_000, 10_000)), None);
    both(
        p(9_000, 11_000, 5_000),
        p(27_000, 11_000, 5_000),
        Walk,
        Err(Block::Unsupported),
    );
}

#[test]
fn bridge_supports_a_crossing_and_blocks_only_its_footprint() {
    both(
        p(9_000, 15_000, 5_000),
        p(27_000, 15_000, 5_000),
        Walk,
        Ok(()),
    );
    both(p(9_000, 15_000, 0), p(27_000, 15_000, 0), Walk, Ok(()));
    assert_eq!(support_at(p(17_000, 15_000, 5_000)), Some(Surface::Bridge));
    assert_eq!(support_at(p(17_000, 15_000, 0)), Some(Surface::Floor(0)));
    for channel in [Sight, Projectile] {
        for y in [14_000, 15_999] {
            both(
                p(18_000, y, 1_600),
                p(18_000, y, 11_600),
                channel,
                Err(Block::Solid(Surface::Bridge)),
            );
        }
        both(
            p(18_000, 16_000, 1_600),
            p(18_000, 16_000, 11_600),
            channel,
            Ok(()),
        );
        both(
            p(18_000, 13_000, 4_800),
            p(18_000, 17_000, 4_800),
            channel,
            Err(Block::Solid(Surface::Bridge)),
        );
        both(
            p(18_000, 13_000, 4_799),
            p(18_000, 17_000, 4_799),
            channel,
            Ok(()),
        );
    }
}

#[test]
fn stair_openings_allow_sight_above_the_ramp_and_walking_on_it() {
    for (index, x) in [(0, 4_500), (1, 31_500)] {
        let base = i64::from(index) * STOREY;
        let stair = Surface::Stair(index);
        both(
            p(x, 10_000, base),
            p(x, 20_000, base + STOREY),
            Walk,
            Ok(()),
        );
        assert_eq!(support_at(p(x, 15_000, base + 2_500)), Some(stair));
        assert_eq!(support_at(p(x, 15_000, base + STOREY)), None);
        assert_eq!(
            support_at(p(x, 20_000, base + STOREY)),
            Some(Surface::Floor(index + 1))
        );
        assert_eq!(support_at(p(x, 13_000, base)), None); // inadequate headroom
        assert_eq!(support_at(p(x, 18_000, base)), Some(Surface::Floor(index)));
        both(
            p(x, 11_000, base + 1_600),
            p(x, 11_000, base + 6_600),
            Sight,
            Ok(()),
        );
        both(
            p(x, 18_000, base + 1_600),
            p(x, 18_000, base + 6_600),
            Sight,
            Err(Block::Solid(stair)),
        );
    }
}

#[test]
fn vent_screens_are_not_portals_or_projectile_paths() {
    let bottom = p(28_000, 3_200, 1_600);
    let middle = p(28_000, 3_200, 6_600);
    let upper = p(28_000, 3_200, 11_600);
    let angled = p(28_000, 4_700, 11_600);
    both(bottom, middle, Sight, Ok(()));
    both(bottom, middle, Projectile, Err(Block::Grate));
    both(middle, upper, Sight, Err(Block::Louvers));
    both(bottom, angled, Sight, Ok(()));
    both(
        angled,
        p(28_000, 3_900, 6_600),
        Projectile,
        Err(Block::Louvers),
    );
    both(p(28_000, 4_700, 1_600), upper, Sight, Err(Block::Louvers));
    assert_eq!(support_at(p(28_000, 4_000, 5_000)), None);
    for channel in [Sight, Walk, Projectile] {
        both(
            p(26_000, 4_000, 0),
            p(28_000, 4_000, 0),
            channel,
            Err(Block::ShaftWall),
        );
    }
}

#[test]
fn open_central_rays_do_not_skip_slab_edges_stairs_or_casing() {
    for channel in [Sight, Projectile] {
        both(p(6000, 0, 1600), p(26899, 29999, 4799), channel, Ok(()));
        both(
            p(6000, 12000, 1600),
            p(6000, 12000, 4800),
            channel,
            Err(Block::Solid(Surface::Floor(1))),
        );
        both(
            p(6000, 15000, 2400),
            p(5999, 15000, 2400),
            channel,
            Err(Block::Solid(Surface::Stair(0))),
        );
        both(
            p(26899, 4000, 1600),
            p(26900, 4000, 1600),
            channel,
            Err(Block::ShaftWall),
        );
    }
}

#[test]
fn finite_bounds_and_zero_length_segments() {
    let ground = p(0, 0, 0);
    both(ground, ground, Walk, Ok(()));
    for point in [
        p(WIDTH, 0, 0),
        p(0, DEPTH, 0),
        p(0, 0, HEIGHT),
        p(i64::MIN, 0, i64::MAX),
    ] {
        assert_eq!(support_at(point), None);
        both(ground, point, Sight, Err(Block::Outside));
    }
}
