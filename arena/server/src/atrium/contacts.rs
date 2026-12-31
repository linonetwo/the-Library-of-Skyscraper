//! Segment parameters stay exact until a single winning point is projected.
use super::{Block, Channel, DEPTH, HEIGHT, Point3Milli as Point, Surface, WIDTH, inside, sweep};
use std::cmp::Ordering;

#[cfg(test)]
mod tests;

/// An unreduced segment parameter. Denominators are always positive.
#[derive(Clone, Copy, Debug, Eq)]
pub struct Fraction {
    pub num: i64,
    pub den: i64,
}

impl Ord for Fraction {
    fn cmp(&self, other: &Self) -> Ordering {
        let cross = |a: &Self, b: &Self| i128::from(a.num) * i128::from(b.den);
        cross(self, other).cmp(&cross(other, self))
    }
}

impl PartialOrd for Fraction {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for Fraction {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}

impl Fraction {
    pub(super) const ZERO: Self = Self { num: 0, den: 1 };
    pub(super) const ONE: Self = Self { num: 1, den: 1 };

    fn point(self, a: Point, b: Point) -> Point {
        // Round the absolute position, not the signed displacement.
        let at = |x, y| (x * self.den + (y - x) * self.num + self.den / 2) / self.den;
        Point {
            x: at(a.x, b.x),
            y: at(a.y, b.y),
            z: at(a.z, b.z),
        }
    }
}

/// Variant order is the tie-breaker. Full instance IDs break equal body entries.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum ContactKind<'a> {
    Solid,
    Cover,
    Outside,
    Pve(&'a str),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Contact<'a> {
    pub at: Fraction,
    pub point: Point,
    pub kind: ContactKind<'a>,
    pub surface: Option<Surface>,
}

// Shared closed slabs for a screen, combat body, or room boundary.
fn clip(a: Point, b: Point, bounds: [[i64; 2]; 3]) -> Option<(Fraction, Fraction)> {
    let (mut entry, mut exit) = (Fraction::ZERO, Fraction::ONE);
    for ((start, end), [lo, hi]) in [(a.x, b.x), (a.y, b.y), (a.z, b.z)].into_iter().zip(bounds) {
        if start.max(end) < lo || start.min(end) > hi {
            return None;
        }
        if start == end {
            continue;
        }
        let den = (end - start).abs();
        let (near, far) = if start < end {
            (lo - start, hi - start)
        } else {
            (start - hi, start - lo)
        };
        entry = entry.max(Fraction { num: near, den });
        exit = exit.min(Fraction { num: far, den });
        if entry > exit {
            return None;
        }
    }
    Some((entry, exit))
}

/// First point on the closed XY/Z slabs, including a grazing endpoint.
pub fn box_entry(a: Point, b: Point, bounds: [[i64; 2]; 3]) -> Option<Fraction> {
    clip(a, b, bounds).map(|(t, _)| t)
}

fn structure(from: Point, to: Point) -> Option<(Fraction, ContactKind<'static>, Option<Surface>)> {
    use ContactKind::{Outside, Solid};
    if !inside(from) {
        return Some((Fraction::ZERO, Outside, None));
    }
    // Scan only up to the exit, without rounding or reparameterizing the ray.
    let exit = if inside(to) {
        None
    } else {
        clip(from, to, [[0, WIDTH], [0, DEPTH], [0, HEIGHT]]).map(|(_, t)| t)
    };
    match sweep::scan(from, to, Channel::Projectile, exit.unwrap_or(Fraction::ONE)) {
        Ok(()) => exit.map(|t| (t, Outside, None)),
        Err((t, Block::Outside)) => Some((t, Outside, None)),
        Err((t, Block::Solid(surface))) => Some((t, Solid, Some(surface))),
        Err((t, _)) => Some((t, Solid, None)),
    }
}

/// Sweep one room-local projectile segment. The caller supplies its first
/// screen entry and a frozen slice of (instance ID, foot position) pairs.
pub fn first_contact<'a>(
    from: Point,
    to: Point,
    cover: Option<Fraction>,
    bodies: &[(&'a str, Point)],
) -> Option<Contact<'a>> {
    let actors = bodies.iter().filter_map(|&(id, p)| {
        let bounds = [
            [p.x - 300, p.x + 300],
            [p.y - 300, p.y + 300],
            [p.z, p.z + 1800],
        ];
        box_entry(from, to, bounds).map(|t| (t, ContactKind::Pve(id), None))
    });
    let (at, kind, surface) = structure(from, to)
        .into_iter()
        .chain(cover.map(|t| (t, ContactKind::Cover, None)))
        .chain(actors)
        .min_by_key(|&(at, kind, _)| (at, kind))?;
    Some(Contact {
        at,
        point: at.point(from, to),
        kind,
        surface,
    })
}
