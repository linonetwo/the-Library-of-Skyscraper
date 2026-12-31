//! Retain the exact entry parameter, even when a half-open solid starts
//! immediately after a cut. Never use the interior sample as the impact.
use super::*;

fn cuts(a: Point3Milli, (dx, dy, dz): (i64, i64, i64), body: i64, end: Fraction) -> Vec<Fraction> {
    let mut cuts = vec![Fraction::ZERO, end];
    let mut cut = |start: i64, delta: i64| {
        let num = -start * delta.signum();
        if num > 0 && num < delta.abs() {
            let at = Fraction {
                num,
                den: delta.abs(),
            };
            if at < end {
                cuts.push(at);
            }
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
    cuts.sort_unstable();
    cuts.dedup();
    cuts
}

pub(super) fn scan(
    a: Point3Milli,
    b: Point3Milli,
    channel: Channel,
    end: Fraction,
) -> Result<(), (Fraction, Block)> {
    // Neither stairs nor the shaft can intersect this convex slice.
    // Walking still needs support checks over the open well.
    let open = |p: Point3Milli| {
        (STAIRS[0].x[1]..CASING.x[0]).contains(&p.x) && p.z % STOREY < STOREY - THICKNESS
    };
    if channel != Channel::Walk && a.z / STOREY == b.z / STOREY && open(a) && open(b) {
        return Ok(());
    }
    let (dx, dy, dz) = (b.x - a.x, b.y - a.y, b.z - a.z);
    // Slats run east-west: 1/10 <= dy/dz <= 1/3.
    let through = dy * dz > 0 && 10 * dy.abs() >= dz.abs() && 3 * dy.abs() <= dz.abs();
    let body = if channel == Channel::Walk { BODY } else { 0 };
    let cuts = cuts(a, (dx, dy, dz), body, end);
    let check = |num: i64, den: i64| {
        Sample {
            x: a.x * den + dx * num,
            y: a.y * den + dy * num,
            z: a.z * den + dz * num,
            d: den,
        }
        .check(channel, through)
        .map(|_| ())
    };
    // Predicates are constant between consecutive cuts. One mediant
    // classifies the entire open interval; the left edge owns its entry.
    for pair in cuts.windows(2) {
        let (lo, hi) = (pair[0], pair[1]);
        check(lo.num, lo.den)
            .and_then(|_| check(lo.num + hi.num, lo.den + hi.den))
            .map_err(|block| (lo, block))?;
    }
    check(end.num, end.den).map_err(|block| (end, block))
}
