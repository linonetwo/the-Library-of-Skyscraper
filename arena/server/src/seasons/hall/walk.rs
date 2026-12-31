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
    West,
    Bridge,
    East,
    Upper,
}

impl Landing {
    pub fn from_edge(edge: &str) -> Option<Self> {
        match edge {
            "hall:ground" => Some(Self::Ground),
            "hall:west" => Some(Self::West),
            "hall:bridge" => Some(Self::Bridge),
            "hall:east" => Some(Self::East),
            "hall:upper" => Some(Self::Upper),
            _ => None,
        }
    }
}

struct Route {
    steps: Vec<Point>,
    west: usize,
    bridge: usize,
    east: usize,
}

const APPROACH: usize = 5;
const HALF_CROSSING: usize = 5;

// Fixed pockets, never a rank among the room's occupants. Even at opposite
// extremes the diagonal (1320 x 1200 mm) is still within melee range.
fn bridge_offset(seat: i64, bot: bool) -> i64 {
    let index = 2 * (seat / 3) + i64::from(bot);
    // 86 seats × human/bot. Coprime stride spreads consecutive arrivals
    // through [-111, 60] rather than placing them one millimetre apart.
    let offset = (index * 37 + 111) % 172 - 111;
    match seat % 3 {
        0 => -600 - offset,
        1 => 600 + offset,
        _ => offset,
    }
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
    let (mut west_stop, mut bridge, mut east_stop) = (0, 0, 0);
    for (x, y, z, n) in [
        (8_000, across, 0, APPROACH as i64),
        (8_000, 8_000, 0, 4),
        (west, 8_000, 0, 2),
        (west, 10_000, 0, 1),
        (west, 20_000, middle, 5),
        (west, 22_000, middle, 1),
        (8_000, 22_000, middle, 2),
        (8_000, across, middle, 4),
        (18_000, across, middle, HALF_CROSSING as i64),
        (28_000, across, middle, HALF_CROSSING as i64),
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
        let end = steps.len() - 1;
        if z == middle {
            match (x, y) {
                (8_000, 22_000) => west_stop = end,
                (18_000, _) => bridge = end,
                (28_000, 8_000) => east_stop = end,
                _ => {}
            }
        }
    }
    Route {
        steps,
        west: west_stop,
        bridge,
        east: east_stop,
    }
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
                for screen in super::cover::landings(&mut vec![], "reading", true) {
                    assert!(!screen.blocks(a, b), "screen clips route {a:?} to {b:?}");
                }
            }
        }
    }
}

#[test]
fn both_approaches_hide_all_three_lanes_until_the_corner() {
    let screens = super::cover::landings(&mut vec![], "energy", false);
    for path in ROUTES.iter() {
        let eye = |i: usize| {
            let mut p = path.steps[i];
            p.z += 1600;
            p
        };
        for (i, start) in [path.west, path.east].into_iter().enumerate() {
            for enemy in ROUTES.iter() {
                let mut target = enemy.steps[enemy.bridge];
                target.z += 1600;
                let stop = eye(start);
                assert!(screens[i].blocks(stop, target));
                assert!(screens[i].blocks(target, stop));
                let corner = eye(if i == 0 { start + 4 } else { start - 4 });
                assert!(!screens[i].blocks(corner, target));
                let higher = Point {
                    z: corner.z + atrium::STOREY,
                    ..target
                };
                assert!(!screens[i].blocks(
                    Point {
                        z: higher.z,
                        ..stop
                    },
                    higher
                ));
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

    // Reserve by stable seat, never by the occupants (including hidden ones).
    // 16 columns × 16 groups of three role lanes. Bots use the half-column.
    // The first five steps converge on the first corner in the original time.
    pub fn hall_position(&self) -> Point {
        if self.owner == super::super::pve::OWNER {
            return self.pve_position.unwrap_or(Point {
                x: 19_200,
                y: 15_000,
                z: 0,
            });
        }
        self.position_at(self.hall_step.unwrap_or_default())
    }

    pub(in crate::seasons) fn hall_steps(&self) -> impl Iterator<Item = (usize, Point)> + '_ {
        (0..self.route().steps.len()).map(|step| (step, self.position_at(step)))
    }

    fn position_at(&self, step: usize) -> Point {
        let (number, bot) = match self.owner.strip_prefix("bot-") {
            Some(id) => (id, true),
            None => (self.owner.trim_start_matches('p'), false),
        };
        let seat = (number.parse::<u32>().unwrap_or(1).saturating_sub(1) % 256) as i64;
        let route = self.route();
        let mut p = route.steps[step.max(APPROACH)];
        // A constant lateral offset keeps each lane on the stair plane and
        // preserves the same turns and support on the return trip.
        let lane = (seat * 73 % 256) * 2 - 256 + i64::from(bot);
        p.x += lane;
        let distance = step.abs_diff(route.bridge);
        if self.bridge_columns && distance < HALF_CROSSING {
            // Interpolate only between the two corners. Same path in reverse.
            p.x += (bridge_offset(seat, bot) - lane) * (HALF_CROSSING - distance) as i64
                / HALF_CROSSING as i64;
        }
        if step < APPROACH {
            let row = seat / 16;
            let x = 16_800 - (seat * 5 % 16) * 500 - i64::from(bot) * 250;
            let y = p.y + [0, 1, -1, 2][row as usize % 4] * 1800 + (row / 4) * 150;
            let at = |a, b| a + (b - a) * step as i64 / APPROACH as i64;
            p.x = at(x, p.x);
            p.y = at(y, p.y);
        }
        p
    }

    pub fn at_archive(&self) -> bool {
        self.hall_step == Some(self.route().west)
    }

    pub fn walk_to(&mut self, goal: Landing) -> &'static str {
        let route = self.route();
        let end = match goal {
            Landing::Ground => 0,
            Landing::West => route.west,
            Landing::Bridge => route.bridge,
            Landing::East => route.east,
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
