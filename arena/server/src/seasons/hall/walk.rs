use super::super::world::Actor;
use serde::{Deserialize, Serialize};
use skyscraper_arena_server::{
    Point3Milli as Point,
    atrium::{self, Surface},
};
use std::sync::LazyLock;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Landing {
    Ground,
    Bridge,
    Upper,
}

impl Landing {
    pub fn from_edge(edge: &str) -> Option<Self> {
        match edge {
            "hall:ground" => Some(Self::Ground),
            "hall:bridge" => Some(Self::Bridge),
            "hall:upper" => Some(Self::Upper),
            _ => None,
        }
    }
}

struct Route {
    steps: Vec<Point>,
    bridge: usize,
}

// Three lanes share the same turns. Subdivision keeps the slope exactly 1:2
// and stops at every corner, so a walk never cuts a chord across the well.
fn route(lane: i64) -> Route {
    let [west, east] = atrium::STAIRS.map(|r| (r.x[0] + r.x[1]) / 2 + lane);
    let middle = atrium::STOREY;
    let high = 2 * middle;
    let across = atrium::DEPTH / 2 + lane;
    let mut steps = vec![Point {
        x: 18_000,
        y: across,
        z: 0,
    }];
    let mut bridge = 0;
    for (x, y, z, n) in [
        (8_000, across, 0, 5),
        (8_000, 8_000, 0, 4),
        (west, 8_000, 0, 2),
        (west, 10_000, 0, 1),
        (west, 20_000, middle, 5),
        (west, 22_000, middle, 1),
        (8_000, 22_000, middle, 2),
        (8_000, across, middle, 4),
        (18_000, across, middle, 5),
        (28_000, across, middle, 5),
        (28_000, 8_000, middle, 4),
        (east, 8_000, middle, 2),
        (east, 10_000, middle, 1),
        (east, 20_000, high, 5),
        (east, 22_000, high, 1),
        (27_000 + lane, 22_000, high, 3),
        (27_000 + lane, 18_000, high, 2),
    ] {
        let start = *steps.last().unwrap();
        for i in 1..=n {
            let at = |a, b| a + (b - a) * i / n;
            steps.push(Point {
                x: at(start.x, x),
                y: at(start.y, y),
                z: at(start.z, z),
            });
        }
        if x == 18_000 && z == middle {
            bridge = steps.len() - 1
        }
    }
    Route { steps, bridge }
}

static ROUTES: LazyLock<[Route; 3]> = LazyLock::new(|| [-600, 0, 600].map(route));

#[test]
fn all_lanes_have_continuous_support_both_ways() {
    use atrium::Channel::Walk;
    for path in ROUTES.iter() {
        assert_eq!(surface(path.steps[path.bridge]), "bridge");
        for pair in path.steps.windows(2) {
            for (a, b) in [(pair[0], pair[1]), (pair[1], pair[0])] {
                assert_eq!(atrium::trace(a, b, Walk), Ok(()), "{a:?} to {b:?}");
            }
        }
    }
}

pub fn surface(p: Point) -> &'static str {
    match atrium::support_at(p).unwrap() {
        Surface::Floor(_) => "floor",
        Surface::Stair(_) => "stair",
        Surface::Bridge => "bridge",
    }
}

impl Actor {
    fn route(&self) -> &'static Route {
        &ROUTES[match self.role.as_str() {
            "scout" => 0,
            "guard" => 2,
            _ => 1,
        }]
    }

    pub fn hall_position(&self, x: i64, y: i64) -> Point {
        self.hall_step
            .map_or(Point { x, y, z: 0 }, |i| self.route().steps[i])
    }

    pub fn walk_to(&mut self, goal: Landing) -> &'static str {
        let route = self.route();
        let end = match goal {
            Landing::Ground => 0,
            Landing::Bridge => route.bridge,
            Landing::Upper => route.steps.len() - 1,
        };
        let i = self.hall_step.unwrap_or_default();
        if i == end {
            return "idle";
        }
        let next = if i < end { i + 1 } else { i - 1 };
        self.hall_step = (next > 0).then_some(next);
        if route.steps[next].z != route.steps[i].z {
            "climbing"
        } else {
            "moving"
        }
    }
}
