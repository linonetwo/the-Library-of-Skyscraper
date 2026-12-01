use super::geometry::{KnownSlot, Segment, TrialGeometry, point};
use crate::tower::asset::{Point, Shape, Surface};
use std::collections::{BTreeMap, VecDeque};

const RADIUS: i64 = 300;
const HEIGHT: i64 = 1700;
type Cell = (i64, i64);
type Key = (usize, Cell);
type Axis = (f64, f64);
type Bounds = [Axis; 3];

fn intersects(from: &Point, to: &Point, bounds: Bounds) -> bool {
    let mut lo: f64 = 0.0;
    let mut hi: f64 = 1.0;
    for ((a, b), (min, max)) in [(from.x, to.x), (from.y, to.y), (from.z, to.z)]
        .into_iter()
        .zip(bounds)
    {
        let (a, b) = (a as f64, b as f64);
        if a == b {
            if a <= min || a >= max {
                return false;
            }
        } else {
            let t1 = (min - a) / (b - a);
            let t2 = (max - a) / (b - a);
            lo = lo.max(t1.min(t2));
            hi = hi.min(t1.max(t2));
            if lo >= hi {
                return false;
            }
        }
    }
    lo < hi
}

fn inflated(x0: i64, x1: i64, y0: i64, y1: i64, z0: i64, z1: i64) -> Bounds {
    [
        ((x0 - RADIUS) as f64, (x1 + RADIUS) as f64),
        ((y0 - RADIUS) as f64, (y1 + RADIUS) as f64),
        ((z0 - HEIGHT) as f64, z1 as f64),
    ]
}

fn supported_cell(surface: &Surface, (u, v): Cell) -> bool {
    surface.walk_mask != 0
        && surface
            .cells_or_strip
            .iter()
            .any(|r| r.v == v && (r.u_min..r.u_max).contains(&u))
}

impl TrialGeometry {
    /// Test the continuous segment against the open interiors of the inflated
    /// solids. Touching a support top or the outer face of a box is legal.
    fn clear(&self, from: &Point, to: &Point, own_flight: Option<&str>) -> bool {
        let hit = |bounds| intersects(from, to, bounds);
        for s in &self.known_geometry.solids {
            let Shape::Box {
                x_min,
                x_max,
                y_min,
                y_max,
            } = s.shape;
            if s.move_mask != 0
                && hit(inflated(
                    x_min,
                    x_max,
                    y_min,
                    y_max,
                    s.z_range.min,
                    s.z_range.max,
                ))
            {
                return false;
            }
        }
        for s in &self.known_geometry.surfaces {
            let z = s.plane.z();
            if from.z.min(to.z) >= z || from.z.max(to.z) + HEIGHT <= z - s.thickness {
                continue;
            }
            if s.cells_or_strip.iter().any(|r| {
                hit(inflated(
                    r.u_min * 1000 - 500,
                    r.u_max * 1000 - 500,
                    r.v * 1000 - 500,
                    r.v * 1000 + 500,
                    z - s.thickness,
                    z,
                ))
            }) {
                return false;
            }
        }
        for c in &self.connectors {
            for s in &c.path {
                let (Some(width), Some(thickness)) = (s.width_mm, s.thickness_mm) else {
                    continue;
                };
                if own_flight == Some(s.support_id.as_str()) {
                    continue;
                }
                // Cull against a conservative enclosure for the sloped body.
                // This can close unusable space under the stair, never open it.
                let (x0, x1) = (s.from.x - 500, s.from.x - 500 + width);
                if hit(inflated(
                    x0,
                    x1,
                    s.from.y,
                    s.to.y,
                    s.from.z - thickness,
                    s.to.z.max(s.from.z),
                )) {
                    return false;
                }
            }
        }
        true
    }

    pub(super) fn validate(&self) -> Result<(), String> {
        for s in &self.known_slots {
            if !self
                .known_geometry
                .supports(&s.surface_id, &s.room_id, &s.point)
                || s.point.x % 1000 != 0
                || s.point.y % 1000 != 0
                || !self.clear(&s.point, &s.point, None)
            {
                return Err(format!("unsafe trial slot {}", s.id));
            }
        }
        for c in &self.connectors {
            if !c.open {
                continue;
            }
            let flight = c
                .path
                .iter()
                .find(|s| s.width_mm.is_some())
                .map(|s| s.support_id.as_str());
            let mut prior = &c.from.point;
            for s in &c.path {
                // Topology and exact support intervals: axis-aligned floor
                // pieces within one voxel run and explicit stair-top segments.
                let mid = point(
                    (s.from.x + s.to.x) / 2,
                    (s.from.y + s.to.y) / 2,
                    (s.from.z + s.to.z) / 2,
                );
                let supported = if let Some(width) = s.width_mm {
                    width >= 500 + RADIUS && s.from.x == s.to.x && s.from.y < s.to.y
                } else {
                    self.known_geometry.surfaces.iter().any(|surface| {
                        surface.id == s.support_id
                            && self
                                .known_geometry
                                .supports(&surface.id, &surface.room_id, &mid)
                            && s.from.z == s.to.z
                            && (s.from.x == s.to.x || s.from.y == s.to.y)
                            && (s.from.x - s.to.x).abs() + (s.from.y - s.to.y).abs() <= 500
                    })
                };
                if xyz(prior) != xyz(&s.from) || !supported || !self.clear(&s.from, &s.to, flight) {
                    return Err(format!("unsafe connector segment {}", s.id));
                }
                prior = &s.to;
            }
            if xyz(prior) != xyz(&c.to.point) {
                return Err(format!("discontinuous connector {}", c.id));
            }
        }
        Ok(())
    }

    /// Search the authorized surface cells. Ordinary edges stay on the
    /// same surface; only held connector polylines can change support.
    pub(super) fn route(
        &self,
        start_surface: &str,
        start: &Point,
        goal: &KnownSlot,
    ) -> Option<Vec<Step>> {
        let surfaces = &self.known_geometry.surfaces;
        let key = |id: &str, p: &Point| {
            Some((
                surfaces.iter().position(|s| s.id == id)?,
                (p.x / 1000, p.y / 1000),
            ))
        };
        let start = key(start_surface, start)?;
        let goal = key(&goal.surface_id, &goal.point)?;
        let anchor = |k: Key| point(k.1.0 * 1000, k.1.1 * 1000, surfaces[k.0].plane.z());
        let mut edges = BTreeMap::<Key, Vec<(Key, usize, bool)>>::new();
        for (i, c) in self.connectors.iter().enumerate().filter(|(_, c)| c.open) {
            let a = key(&c.from.surface_id, &c.from.point)?;
            let b = key(&c.to.surface_id, &c.to.point)?;
            edges.entry(a).or_default().push((b, i, false));
            if c.direction == "both" {
                edges.entry(b).or_default().push((a, i, true));
            }
        }
        let mut prev = BTreeMap::<Key, (Key, Option<(usize, bool)>)>::new();
        let mut q = VecDeque::from([start]);
        prev.insert(start, (start, None));
        while let Some(k) = q.pop_front() {
            if k == goal {
                break;
            }
            let mut add = |dest, connector| {
                if let std::collections::btree_map::Entry::Vacant(e) = prev.entry(dest) {
                    e.insert((k, connector));
                    q.push_back(dest);
                }
            };
            // Prefer equal length routes with fewer visual turns.
            let (u, v) = k.1;
            for cell in [(u + 1, v), (u - 1, v), (u, v + 1), (u, v - 1)] {
                let neighbor = (k.0, cell);
                if supported_cell(&surfaces[k.0], cell)
                    && self.clear(&anchor(k), &anchor(neighbor), None)
                {
                    add(neighbor, None);
                }
            }
            if let Some(jumps) = edges.get(&k) {
                for &(dest, i, reverse) in jumps {
                    add(dest, Some((i, reverse)));
                }
            }
        }
        let mut chain = Vec::new();
        let mut curr = goal;
        while curr != start {
            let &(p, c) = prev.get(&curr)?;
            chain.push((p, c, curr));
            curr = p;
        }
        let mut route: Vec<Step> = Vec::new();
        for (from, edge, to) in chain.into_iter().rev() {
            if let Some((i, reverse)) = edge {
                let c = &self.connectors[i];
                let (from_endpoint, to_endpoint) = if reverse {
                    (&c.to.endpoint_id, &c.from.endpoint_id)
                } else {
                    (&c.from.endpoint_id, &c.to.endpoint_id)
                };
                let indices: Box<dyn Iterator<Item = usize>> = if reverse {
                    Box::new((0..c.path.len()).rev())
                } else {
                    Box::new(0..c.path.len())
                };
                for j in indices {
                    let mut segment = c.path[j].clone();
                    if reverse {
                        std::mem::swap(&mut segment.from, &mut segment.to);
                    }
                    route.push(Step {
                        segment,
                        connector_id: Some(c.id.clone()),
                        from_endpoint: Some(from_endpoint.clone()),
                        to_endpoint: Some(to_endpoint.clone()),
                    });
                }
            } else {
                let (a, b) = (anchor(from), anchor(to));
                if let Some(last) = route.last_mut().filter(|s| {
                    s.connector_id.is_none()
                        && s.segment.support_id == surfaces[from.0].id
                        && direction(&s.segment.from, &s.segment.to) == direction(&a, &b)
                }) {
                    last.segment.to = b;
                } else {
                    route.push(Step {
                        segment: Segment {
                            id: format!("walk/{}", route.len()),
                            from: a,
                            to: b,
                            support_id: surfaces[from.0].id.clone(),
                            floor_id: Some(surfaces[from.0].floor_id.clone()),
                            width_mm: None,
                            thickness_mm: None,
                        },
                        connector_id: None,
                        from_endpoint: None,
                        to_endpoint: None,
                    });
                }
            }
        }
        Some(route)
    }
}
fn xyz(p: &Point) -> (i64, i64, i64) {
    (p.x, p.y, p.z)
}
fn direction(a: &Point, b: &Point) -> (i64, i64) {
    ((b.x - a.x).signum(), (b.y - a.y).signum())
}

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub segment: Segment,
    pub connector_id: Option<String>,
    pub from_endpoint: Option<String>,
    pub to_endpoint: Option<String>,
}
impl Step {
    pub fn ticks(&self) -> u64 {
        let a = &self.segment.from;
        let b = &self.segment.to;
        let (x, y, z) = (a.x - b.x, a.y - b.y, a.z - b.z);
        let length = ((x * x + y * y + z * z) as f64).sqrt().ceil() as u64;
        length
            .div_ceil(if self.segment.width_mm.is_some() {
                900
            } else {
                1500
            })
            .max(1)
    }
}
