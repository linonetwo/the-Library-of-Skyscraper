use serde_json::{Value, json};
use skyscraper_arena_server::{Point3Milli as Point, atrium};

/// Opaque volumes on the solid strip between the route and the well.
#[derive(Debug)]
pub(super) struct Screen {
    x: i64,
    y: i64,
}

const HALF_WIDTH: i64 = 550;
const HALF_DEPTH: i64 = 900;
const HEIGHT: i64 = 2_500;

pub(super) fn landings(furniture: &mut Vec<Value>, room: &str, reading_desk: bool) -> Vec<Screen> {
    let kind = if room == "energy" {
        "SteamWall"
    } else {
        "Archive"
    };
    let screens = vec![
        Screen {
            x: 9_250,
            y: 21_000,
        },
        Screen {
            x: 26_750,
            y: 9_000,
        },
    ];
    for (s, stop) in screens.iter().zip(["hall:west", "hall:east"]) {
        let kind = if stop == "hall:west" && reading_desk {
            "Archive"
        } else {
            kind
        };
        furniture.push(json!({
            "kind":kind,"x":s.x,"y":s.y,"z":atrium::STOREY,"lit":false,
            "cover":stop,"size":[2*HALF_WIDTH,2*HALF_DEPTH,HEIGHT]
        }));
    }
    screens
}

impl Screen {
    /// Clip t in a + t(b-a) against three solid slabs. Fractions keep
    /// grazing shots identical in both directions. All units are mm.
    pub(super) fn blocks(&self, a: Point, b: Point) -> bool {
        let floor = atrium::STOREY;
        let mut enter = (0, 1);
        let mut exit = (1, 1);
        for (start, end, lo, hi) in [
            (a.x, b.x, self.x - HALF_WIDTH, self.x + HALF_WIDTH),
            (a.y, b.y, self.y - HALF_DEPTH, self.y + HALF_DEPTH),
            (a.z, b.z, floor, floor + HEIGHT),
        ] {
            if start.max(end) < lo || start.min(end) > hi {
                return false;
            }
            if start == end {
                continue;
            }
            let d = (end - start).abs();
            let (near, far) = if start < end {
                (lo - start, hi - start)
            } else {
                (start - hi, start - lo)
            };
            if near * enter.1 > enter.0 * d {
                enter = (near, d);
            }
            if far * exit.1 < exit.0 * d {
                exit = (far, d);
            }
            if enter.0 * exit.1 > exit.0 * enter.1 {
                return false;
            }
        }
        true
    }
}
