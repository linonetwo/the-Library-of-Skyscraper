//! One finite, immutable three-storey room. All coordinates are millimetres.
//! Sight and projectiles use point rays; walking uses a vertical 1.8 m body
//! with zero radius and feet on a continuous surface. No pathfinding or fog.
use crate::Point3Milli;

#[cfg(test)]
mod tests;

pub const WIDTH: i64 = 36_000;
pub const DEPTH: i64 = 30_000;
pub const STOREY: i64 = 5_000;
pub const HEIGHT: i64 = 3 * STOREY;
const THICKNESS: i64 = 200;
const BODY: i64 = 1_800;

/// Half-open footprint, also available to consumers drawing the room.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: [i64; 2],
    pub y: [i64; 2],
}

pub const WELL: Rect = Rect {
    x: [10_000, 26_000],
    y: [7_000, 23_000],
};
pub const BRIDGE: Rect = Rect {
    x: WELL.x,
    y: [14_000, 16_000],
};
/// F0 -> F1, then F1 -> F2. Both rise in +Y at 1:2.
pub const STAIRS: [Rect; 2] = [
    Rect {
        x: [3_000, 6_000],
        y: [10_000, 20_000],
    },
    Rect {
        x: [30_000, 33_000],
        y: [10_000, 20_000],
    },
];
pub const VENT: Rect = Rect {
    x: [27_000, 29_000],
    y: [3_000, 5_000],
};
const CASING: Rect = Rect {
    x: [26_900, 29_100],
    y: [2_900, 5_100],
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Sight,
    Walk,
    Projectile,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    Floor(u8),
    Bridge,
    Stair(u8),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Block {
    Outside,
    Solid(Surface),
    ShaftWall,
    Grate,
    Louvers,
    Unsupported,
}

fn inside(p: Point3Milli) -> bool {
    (0..WIDTH).contains(&p.x) && (0..DEPTH).contains(&p.y) && (0..HEIGHT).contains(&p.z)
}

// A position expressed in units of 1/d mm. Keep intersections exact, including
// shared rectangle boundaries and half-millimetre stair heights.
#[derive(Clone, Copy)]
struct Sample {
    x: i64,
    y: i64,
    z: i64,
    d: i64,
}

impl Sample {
    fn in_rect(self, r: Rect) -> bool {
        (r.x[0] * self.d..r.x[1] * self.d).contains(&self.x)
            && (r.y[0] * self.d..r.y[1] * self.d).contains(&self.y)
    }

    // Signed separation from the top, doubled for the sloped plates.
    fn plates(self) -> impl Iterator<Item = (Surface, i64)> {
        let floors = (0..=2u8).filter_map(move |level| {
            let surface = if level == 0 {
                Surface::Floor(0)
            } else if self.in_rect(VENT) || self.in_rect(STAIRS[usize::from(level - 1)]) {
                return None;
            } else if self.in_rect(WELL) {
                if level != 1 || !self.in_rect(BRIDGE) {
                    return None;
                }
                Surface::Bridge
            } else {
                Surface::Floor(level)
            };
            Some((surface, 2 * (self.z - i64::from(level) * STOREY * self.d)))
        });
        let stairs = STAIRS
            .into_iter()
            .enumerate()
            .filter(move |(_, r)| self.in_rect(*r))
            .map(move |(index, r)| {
                let rise = self.y - r.y[0] * self.d;
                (
                    Surface::Stair(index as u8),
                    2 * (self.z - index as i64 * STOREY * self.d) - rise,
                )
            });
        floors.chain(stairs)
    }

    fn check(self, channel: Channel, through_louvers: bool) -> Result<Option<Surface>, Block> {
        let body = if channel == Channel::Walk { BODY } else { 0 };
        if self.z + body * self.d >= HEIGHT * self.d {
            return Err(Block::Outside);
        }
        if self.in_rect(CASING) && !self.in_rect(VENT) {
            return Err(Block::ShaftWall);
        }
        if self.in_rect(VENT) {
            // Screens filter rays but never supply a walkable floor.
            for (top, filter, transparent) in [
                (STOREY, Block::Grate, true),
                (2 * STOREY, Block::Louvers, through_louvers),
            ] {
                if self.z < top * self.d
                    && self.z + body * self.d >= (top - THICKNESS) * self.d
                    && !(channel == Channel::Sight && transparent)
                {
                    return Err(filter);
                }
            }
        }
        let mut support = None;
        for (surface, delta) in self.plates() {
            if delta < 0 && delta >= -2 * (THICKNESS + body) * self.d {
                return Err(Block::Solid(surface));
            }
            if delta == 0 {
                support = Some(surface);
            }
        }
        if channel == Channel::Walk && support.is_none() {
            return Err(Block::Unsupported);
        }
        Ok(support)
    }
}

/// Walkable support at an exact foot position, including head clearance.
pub fn support_at(p: Point3Milli) -> Option<Surface> {
    if !inside(p) {
        return None;
    }
    Sample {
        x: p.x,
        y: p.y,
        z: p.z,
        d: 1,
    }
    .check(Channel::Walk, false)
    .ok()
    .flatten()
}

/// Test a straight segment, including both endpoints. For walking, split a
/// polyline at landings; for sight use eyes, not the actors' foot positions.
/// Returns the first obstruction, not an inferred route around it.
pub fn trace(a: Point3Milli, b: Point3Milli, channel: Channel) -> Result<(), Block> {
    if !inside(a) || !inside(b) {
        return Err(Block::Outside);
    }
    // Inside this convex slice neither stairs nor the shaft can intersect a
    // same-storey ray. Keep the slab's lower boundary on the exact path.
    // Walking still needs a support check, including over the open well.
    let open = |p: Point3Milli| {
        (STAIRS[0].x[1]..CASING.x[0]).contains(&p.x) && p.z % STOREY < STOREY - THICKNESS
    };
    if channel != Channel::Walk && a.z / STOREY == b.z / STOREY && open(a) && open(b) {
        return Ok(());
    }
    let (dx, dy, dz) = (b.x - a.x, b.y - a.y, b.z - a.z);
    // Slats run east-west. Looking up towards +Y (or back along the
    // same ray), admit slopes 1/10 <= dy/dz <= 1/3.
    let through_louvers = dy * dz > 0 && 10 * dy.abs() >= dz.abs() && 3 * dy.abs() <= dz.abs();
    let mut cuts = vec![(0i64, 1i64), (1, 1)];
    // Insert t where a linear expression changes sign. All denominators
    // are positive and <= 60,000 because both endpoints are in the room.
    let mut cut = |start: i64, delta: i64| {
        let n = -start * delta.signum();
        if n > 0 && n < delta.abs() {
            cuts.push((n, delta.abs()));
        }
    };
    for r in [WELL, BRIDGE, STAIRS[0], STAIRS[1], VENT, CASING] {
        for x in r.x {
            cut(a.x - x, dx);
        }
        for y in r.y {
            cut(a.y - y, dy);
        }
    }
    let body = if channel == Channel::Walk { BODY } else { 0 };
    cut(a.z + body - HEIGHT, dz);
    for level in 0..=2 {
        let base = level * STOREY;
        for offset in [0, THICKNESS + body] {
            cut(a.z + offset - base, dz);
            if let Some(stair) = STAIRS.get(level as usize) {
                cut(2 * (a.z + offset - base) - (a.y - stair.y[0]), 2 * dz - dy);
            }
        }
    }
    cuts.sort_unstable_by(|&(n, d), &(m, e)| (n * e).cmp(&(m * d)));
    cuts.dedup_by(|a, b| a.0 * b.1 == b.0 * a.1);
    let check = |(n, d): (i64, i64)| {
        Sample {
            x: a.x * d + dx * n,
            y: a.y * d + dy * n,
            z: a.z * d + dz * n,
            d,
        }
        .check(channel, through_louvers)
        .map(|_| ())
    };
    // Between consecutive cuts every predicate is constant. Test the exact
    // boundary and one interior point (the mediant), never a fixed ray step.
    for pair in cuts.windows(2) {
        let [(n, d), (m, e)] = [pair[0], pair[1]];
        check((n, d))?;
        check((n + m, d + e))?;
    }
    check((1, 1))
}
