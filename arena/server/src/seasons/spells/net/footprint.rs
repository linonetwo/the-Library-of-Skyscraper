use super::*;
use crate::seasons::spells::Pending;
use skyscraper_arena_server::atrium::{self, Channel, Surface};

// Integer unit directions at 22.5° intervals keep saved and replayed points identical.
const RAYS: [(i64, i64); 16] = [
    (1000, 0),
    (923, 382),
    (707, 707),
    (382, 923),
    (0, 1000),
    (-382, 923),
    (-707, 707),
    (-923, 382),
    (-1000, 0),
    (-923, -382),
    (-707, -707),
    (-382, -923),
    (0, -1000),
    (382, -923),
    (707, -707),
    (923, -382),
];

fn along(from: Point, (dx, dy): (i64, i64), r: i64) -> Point {
    Point {
        x: from.x + dx * r / 1000,
        y: from.y + dy * r / 1000,
        z: from.z,
    }
}

fn side(a: Point, b: Point, p: Point) -> i64 {
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}

impl Field {
    pub(super) fn contains(&self, world: &World, a: &Actor) -> bool {
        let point = a.hall_position();
        let c = self.center;
        if a.room_id != self.room || point.z != c.z {
            return false;
        }
        self.polygon
            .iter()
            .zip(self.polygon.iter().cycle().skip(1))
            .any(|(&u, &v)| {
                side(c, u, v) > 0
                    && side(c, u, point) >= 0
                    && side(u, v, point) >= 0
                    && side(v, c, point) >= 0
            })
            && world.linked(self.room, c, point)
    }
}

impl World {
    fn linked(&self, room: Hex, from: Point, to: Point) -> bool {
        matches!(
            atrium::support_at(to),
            Some(Surface::Floor(_) | Surface::Bridge)
        ) && self.clear_line(room, from, to, Channel::Walk)
    }

    pub(in crate::seasons::spells) fn anchors<'a>(
        &'a self,
        a: &'a Actor,
    ) -> impl Iterator<Item = Landing> + 'a {
        let origin = a.hall_position();
        let visible = self.point_spotter(&a.owner);
        let rings = [2400, 4000]
            .into_iter()
            .flat_map(move |r| RAYS.iter().map(move |&dir| along(origin, dir, r)));
        std::iter::once(origin)
            .chain(rings)
            .enumerate()
            .filter_map(move |(step, point)| {
                (visible(a.room_id, point) && self.linked(a.room_id, origin, point)).then_some(
                    Landing {
                        kind: Ground::Net,
                        step,
                        point,
                    },
                )
            })
    }

    pub(in crate::seasons::spells) fn weave(&self, cast: &Pending, center: Point) -> Field {
        let rim = RAYS.map(|dir| {
            let (mut near, mut far) = (0, RADIUS + 1);
            while far - near > 1 {
                let d = (near + far) / 2;
                if self.linked(cast.room, center, along(center, dir, d)) {
                    near = d
                } else {
                    far = d
                }
            }
            along(center, dir, near)
        });
        let mut polygon = Vec::with_capacity(rim.len());
        for (&u, &v) in rim.iter().zip(rim.iter().cycle().skip(1)) {
            polygon.push(u);
            if !self.linked(cast.room, u, v) {
                polygon.push(self.inset(cast.room, center, u, v));
            }
        }
        Field {
            id: format!("{}:{}:{}:{}", cast.start, center.x, center.y, center.z),
            room: cast.room,
            center,
            start: cast.release_tick(),
            polygon,
        }
    }

    // Two spokes may straddle a concave corner. Pull the midpoint inward
    // until both new edges also have continuous floor under them.
    fn inset(&self, room: Hex, c: Point, u: Point, v: Point) -> Point {
        let dir = ((u.x + v.x) / 2 - c.x, (u.y + v.y) / 2 - c.y);
        let (mut lo, mut hi) = (0, 1000);
        while hi - lo > 1 {
            let r = (lo + hi) / 2;
            let p = along(c, dir, r);
            if [c, u, v].into_iter().all(|a| self.linked(room, a, p)) {
                lo = r
            } else {
                hi = r
            }
        }
        along(c, dir, lo)
    }
}
