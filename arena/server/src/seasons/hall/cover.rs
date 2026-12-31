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
    pub(super) fn entry(&self, a: Point, b: Point) -> Option<atrium::Fraction> {
        let floor = atrium::STOREY;
        atrium::box_entry(
            a,
            b,
            [
                [self.x - HALF_WIDTH, self.x + HALF_WIDTH],
                [self.y - HALF_DEPTH, self.y + HALF_DEPTH],
                [floor, floor + HEIGHT],
            ],
        )
    }

    #[cfg(test)]
    pub(super) fn blocks(&self, a: Point, b: Point) -> bool {
        self.entry(a, b).is_some()
    }
}
