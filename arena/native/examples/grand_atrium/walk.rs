use super::super::{STOREY, floor_at, stair_x};
use bevy::prelude::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Support {
    Floor(i32),
    Flight(i32),
}

#[derive(Clone, Copy, Debug)]
pub struct Feet {
    pub pos: Vec2,
    pub support: Support,
}

#[derive(Resource, Default)]
pub struct Blockers(Vec<(i32, Rect)>);

impl Blockers {
    pub fn add(&mut self, base: Vec3, half: Vec2) {
        let margin = half + Vec2::splat(0.12);
        self.0.push((
            (base.y / STOREY) as i32,
            Rect::from_corners(base.xz() - margin, base.xz() + margin),
        ));
    }
}

fn in_lane(x: f32, lower: i32) -> bool {
    (0.0..3.0).contains(&(x - stair_x(lower) as f32))
}

impl Feet {
    pub fn world(self) -> Vec3 {
        let y = match self.support {
            Support::Floor(n) => n as f32 * STOREY,
            Support::Flight(n) => n as f32 * STOREY + (self.pos.y + 5.) * 0.5,
        };
        Vec3::new(self.pos.x, y, self.pos.y)
    }

    // Keep the chosen surface: under a staircase and on it are distinct states
    // even at the same X/Z. Only cross a flight's short ends, never its rails.
    fn step(&self, p: Vec2, obstacles: &Blockers) -> Option<Self> {
        use Support::*;
        let support = match self.support {
            Flight(n) if !in_lane(p.x, n) => return None,
            Flight(n) if p.y < -5. => Floor(n),
            Flight(n) if p.y >= 5. => Floor(n + 1),
            Floor(n) if n < 2 && self.pos.y < -5. && p.y >= -5. && in_lane(p.x, n) => Flight(n),
            Floor(n) if n > 0 && self.pos.y >= 5. && p.y < 5. && in_lane(p.x, n - 1) => {
                Flight(n - 1)
            }
            current => current,
        };
        if let Floor(n) = support {
            if !floor_at(n, p.x.floor() as i32, p.y.floor() as i32)
                || ((8.9..11.1).contains(&p.x) && (-12.1..-9.9).contains(&p.y))
            {
                return None;
            }
            // #287: 1.8 m headroom plus the 0.2 m stair slab.
            if n < 2 && in_lane(p.x, n) && (-5.0..=-1.0).contains(&p.y) {
                return None;
            }
            if obstacles
                .0
                .iter()
                .any(|(level, rect)| *level == n && rect.contains(p))
            {
                return None;
            }
        }
        Some(Self { pos: p, support })
    }

    pub fn advance(&mut self, delta: Vec2, obstacles: &Blockers) {
        // Small axis sweeps allow wall sliding and prevent skipping a shaft or prop at low FPS.
        let count = (delta.length() / 0.05).ceil().max(1.) as usize;
        let d = delta / count as f32;
        for _ in 0..count {
            for axis in [Vec2::X * d.x, Vec2::Y * d.y] {
                if let Some(next) = self.step(self.pos + axis, obstacles) {
                    *self = next;
                }
            }
        }
    }
}

pub const START: Feet = Feet {
    pos: Vec2::new(3.6, 4.65),
    support: Support::Floor(0),
};

// The tour supplies input targets only, never heights or floor changes.
pub const ROUTE: &[Vec2] = &[
    Vec2::new(-7.2, 4.65),
    Vec2::new(-7.2, -6.7),
    Vec2::new(-13.5, -6.7),
    Vec2::new(-13.5, 0.),
    Vec2::new(-13.5, 5.6),
    Vec2::new(-11.1, 5.6),
    Vec2::new(-11.1, 0.),
    Vec2::ZERO,
    Vec2::new(10.3, 0.),
    Vec2::new(10.3, -6.25),
    Vec2::new(13.5, -6.25),
    Vec2::new(13.5, 0.),
    Vec2::new(13.5, 5.7),
    Vec2::new(9., 5.7),
];

#[cfg(test)]
mod tests {
    use super::*;
    use Support::*;
    #[test]
    fn both_ways() {
        let mut feet = START;
        let empty = Blockers::default();
        for (i, &p) in ROUTE.iter().enumerate() {
            feet.advance(p - feet.pos, &empty);
            assert!(feet.pos.distance(p) < 0.001);
            if i == 3 || i == 11 {
                assert!((feet.world().y - if i == 3 { 2.5 } else { 7.5 }).abs() < 0.001);
            }
        }
        assert_eq!(feet.support, Floor(2));
        for p in ROUTE.iter().rev().copied().chain([START.pos]) {
            feet.advance(p - feet.pos, &empty);
            assert!(feet.pos.distance(p) < 0.001);
        }
        assert_eq!(feet.support, Floor(0));
    }
    #[test]
    fn edges_and_clearance() {
        let empty = Blockers::default();
        let at = |x, z, n| Feet {
            pos: Vec2::new(x, z),
            support: Floor(n),
        };
        for mut feet in [
            at(0., 0., 1),
            at(0., -9., 2),
            at(10., -13., 0),
            at(-13.5, 0., 0),
        ] {
            let delta = if feet.pos.x < 0. { -Vec2::Y } else { Vec2::Y };
            let before = feet.pos;
            feet.advance(delta * 4., &empty);
            assert!(feet.pos.distance(before) <= 1.001);
            assert_eq!(feet.world().y % STOREY, 0.);
        }
        let mut walker = at(-13.5, -6., 0);
        walker.advance(Vec2::Y * 6., &empty);
        walker.advance(Vec2::X * 5., &empty);
        assert_eq!(walker.support, Flight(0));
        assert!(walker.pos.x < -12.);
    }
}
