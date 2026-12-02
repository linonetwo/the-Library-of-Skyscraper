//! Server validation of proposed stair strips against held tower geometry.
//! The separate extension keeps the study v1 map and its identity unchanged.
use super::asset::{Point, Shape, TowerMap};
use serde::{Deserialize, Serialize};

const BODY_RADIUS: i64 = 300;
const MIN_HEADROOM: i64 = 1700;
const COORD_LIMIT: i64 = 1_000_000;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Landing {
    pub socket_id: String,
    pub floor_id: String,
    pub room_id: String,
    pub surface_id: String,
    pub point: Point,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StairStrip {
    pub id: String,
    pub from: Point,
    pub to: Point,
    pub width_milli: i64,
    pub thickness_milli: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StairProposal {
    pub id: String,
    pub from: Landing,
    pub to: Landing,
    pub headroom_milli: i64,
    pub supports: Vec<StairStrip>,
}

/// In-memory proof that this connector's endpoints and strips were checked.
/// Save the proposal alongside the base map and rebake when loading.
#[derive(Debug)]
pub struct BakedStair {
    proposal: StairProposal,
    joints: Vec<JointPad>,
}

/// Top and footprint of a supported turn; this volume is rendered as part
/// of the connector. Each strip terminates on the pad at its joint point.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JointPad {
    pub center: Point,
    pub half_width_milli: i64,
    pub thickness_milli: i64,
}

#[derive(Debug)]
pub struct Sample<'a> {
    pub point: Point,
    pub support_id: &'a str,
    pub standing: Option<&'a Landing>,
}

fn xyz(p: &Point) -> [i64; 3] {
    [p.x, p.y, p.z]
}

fn point_at(a: &Point, b: &Point, t: i64, duration: i64) -> Point {
    let lerp = |a: i64, b: i64| a + (b - a) * t / duration;
    Point {
        x: lerp(a.x, b.x),
        y: lerp(a.y, b.y),
        z: lerp(a.z, b.z),
    }
}

impl StairStrip {
    fn length(&self) -> i64 {
        (((self.to.x - self.from.x).pow(2)
            + (self.to.y - self.from.y).pow(2)
            + (self.to.z - self.from.z).pow(2)) as u64)
            .isqrt() as i64
    }
}

impl BakedStair {
    fn bake(map: &TowerMap, proposal: StairProposal, limits: BakeLimits) -> Result<Self, String> {
        if !(1..=1000).contains(&limits.max_grade_permille) {
            return Err("invalid approved stair grade".into());
        }
        let validate_landing = |l: &Landing| {
            map.floors.iter().any(|f| f.id == l.floor_id)
                && map
                    .surfaces
                    .iter()
                    .any(|s| s.id == l.surface_id && s.floor_id == l.floor_id)
                && [-BODY_RADIUS, BODY_RADIUS - 1].into_iter().all(|dx| {
                    [-BODY_RADIUS, BODY_RADIUS - 1].into_iter().all(|dy| {
                        map.supports(
                            &l.surface_id,
                            &l.room_id,
                            &Point {
                                x: l.point.x + dx,
                                y: l.point.y + dy,
                                z: l.point.z,
                            },
                        )
                    })
                })
        };
        if proposal.headroom_milli < MIN_HEADROOM
            || proposal.headroom_milli > 10_000
            || proposal.from.floor_id == proposal.to.floor_id
            || proposal.from.point.z >= proposal.to.point.z
            || proposal.supports.len() < 3
            || proposal.supports.len() > 128
            || !xyz(&proposal.from.point)
                .into_iter()
                .chain(xyz(&proposal.to.point))
                .all(|n| (-COORD_LIMIT..=COORD_LIMIT).contains(&n))
            || !validate_landing(&proposal.from)
            || !validate_landing(&proposal.to)
        {
            return Err("stairs require legal landings on ascending distinct floors".into());
        }
        let mut prior = &proposal.from.point;
        let mut joints = Vec::new();
        let mut ids = std::collections::BTreeSet::new();
        for (i, strip) in proposal.supports.iter().enumerate() {
            let a = &strip.from;
            let b = &strip.to;
            if !xyz(a)
                .into_iter()
                .chain(xyz(b))
                .all(|n| (-COORD_LIMIT..=COORD_LIMIT).contains(&n))
                || !ids.insert(&strip.id)
                || xyz(prior) != xyz(a)
                || (a.x == b.x) == (a.y == b.y)
                || a.z > b.z
                || !(BODY_RADIUS * 2..=10000).contains(&strip.width_milli)
                || !(1..=1000).contains(&strip.thickness_milli)
                || ((i == 0 || i == proposal.supports.len() - 1) && a.z != b.z)
            {
                return Err(format!("invalid stair strip {}", strip.id));
            }
            let horizontal = (b.x - a.x).abs() + (b.y - a.y).abs();
            if (b.z - a.z) * 1000 > horizontal * i64::from(limits.max_grade_permille) {
                return Err(format!(
                    "stair grade exceeds approved limit on {}",
                    strip.id
                ));
            }
            // axis-aligned strips with square ends meet at the shared center
            // line. The body stays inside at a turn only with a shared pad.
            if i > 0 {
                let prev = &proposal.supports[i - 1];
                let turns = (prev.from.x == prev.to.x) != (a.x == b.x);
                let dot = (prev.to.x - prev.from.x) * (b.x - a.x)
                    + (prev.to.y - prev.from.y) * (b.y - a.y);
                if (!turns && dot <= 0) || (turns && (prev.from.z != prev.to.z && a.z != b.z)) {
                    return Err(format!("unsupported stair joint {}", strip.id));
                }
                if turns {
                    joints.push(JointPad {
                        center: a.clone(),
                        half_width_milli: BODY_RADIUS,
                        thickness_milli: prev.thickness_milli.min(strip.thickness_milli),
                    });
                }
            }
            if !clear(map, strip, proposal.headroom_milli) {
                return Err(format!("stair clearance blocked on {}", strip.id));
            }
            prior = b;
        }
        if xyz(prior) != xyz(&proposal.to.point) {
            return Err("stairs do not end on their destination landing".into());
        }
        Ok(Self { proposal, joints })
    }

    pub fn strips(&self) -> &[StairStrip] {
        &self.proposal.supports
    }
    pub fn joint_pads(&self) -> &[JointPad] {
        &self.joints
    }

    pub fn id(&self) -> &str {
        &self.proposal.id
    }
    pub fn total_milli(&self) -> i64 {
        self.proposal.supports.iter().map(StairStrip::length).sum()
    }
    /// Sample by distance along the same held strips in either direction.
    /// The destination remains a transit target until the last millimetre.
    pub fn sample(&self, distance_milli: i64, reverse: bool) -> Sample<'_> {
        let total = self.total_milli();
        let d = distance_milli.clamp(0, total);
        let canonical = if reverse { total - d } else { d };
        if canonical == 0 || canonical == total {
            let landing = if canonical == 0 {
                &self.proposal.from
            } else {
                &self.proposal.to
            };
            return Sample {
                point: landing.point.clone(),
                support_id: &landing.surface_id,
                standing: Some(landing),
            };
        }
        let mut remaining = canonical;
        for strip in &self.proposal.supports {
            let length = strip.length();
            if remaining <= length {
                return Sample {
                    point: point_at(&strip.from, &strip.to, remaining, length),
                    support_id: &strip.id,
                    standing: None,
                };
            }
            remaining -= length;
        }
        unreachable!("distance clamped to the baked stair")
    }
}

fn clear(map: &TowerMap, strip: &StairStrip, height: i64) -> bool {
    // Sweep a conservative square body / reserved headroom over the full
    // path. Open intervals allow contact with its support or an outer face.
    let hits = |x0, x1, y0, y1, z0, z1| {
        let limits = [
            (x0 - BODY_RADIUS, x1 + BODY_RADIUS),
            (y0 - BODY_RADIUS, y1 + BODY_RADIUS),
            (z0 - height, z1),
        ];
        let mut lo: f64 = 0.0;
        let mut hi: f64 = 1.0;
        for ((a, b), (min, max)) in xyz(&strip.from).into_iter().zip(xyz(&strip.to)).zip(limits) {
            if a == b {
                if a <= min || a >= max {
                    return false;
                }
            } else {
                let x = (min - a) as f64 / (b - a) as f64;
                let y = (max - a) as f64 / (b - a) as f64;
                lo = lo.max(x.min(y));
                hi = hi.min(x.max(y));
                if lo >= hi {
                    return false;
                }
            }
        }
        lo < hi
    };
    !map.solids.iter().any(|s| {
        let Shape::Box {
            x_min,
            x_max,
            y_min,
            y_max,
        } = s.shape;
        s.move_mask != 0 && hits(x_min, x_max, y_min, y_max, s.z_range.min, s.z_range.max)
    }) && !map.surfaces.iter().any(|s| {
        let z = s.plane.z();
        s.cells_or_strip.iter().any(|r| {
            hits(
                r.u_min * 1000 - 500,
                r.u_max * 1000 - 500,
                r.v * 1000 - 500,
                r.v * 1000 + 500,
                z - s.thickness,
                z,
            )
        })
    })
}

/// Translate the authoring proposal to authority fields. Resolve the room
/// support IDs from the already-baked room geometry, never from author input.
pub fn bake_generated_stair(
    map: &TowerMap,
    generated: GeneratedStair,
    sockets: &[RegisteredSocket],
    limits: BakeLimits,
) -> Result<BakedStair, String> {
    if generated.kind != "always-open-walk"
        || generated.mode != "ramp-stair-proposal"
        || generated.direction != "bidirectional"
        || generated.centerline_milli.len() != generated.supports.len() + 1
        || generated
            .supports
            .iter()
            .zip(generated.centerline_milli.windows(2))
            .any(|(s, p)| {
                xyz(&s.from) != xyz(&p[0])
                    || xyz(&s.to) != xyz(&p[1])
                    || s.width_milli != generated.width_milli
            })
    {
        return Err("invalid generated stair proposal".into());
    }
    let bind = |author: GeneratedSocket, tangent, from| {
        let socket = sockets
            .iter()
            .find(|s| s.landing.socket_id == author.socket_id)
            .ok_or("unregistered stair socket")?;
        let l = &socket.landing;
        let boundary = author
            .boundary_anchor_milli
            .as_ref()
            .unwrap_or(&author.position_milli);
        let inward = i64::from(limits.landing_inset_milli);
        if sockets
            .iter()
            .filter(|s| s.landing.socket_id == author.socket_id)
            .count()
            != 1
            || l.floor_id != author.floor_id
            || l.room_id != author.room_id
            || xyz(&socket.boundary_anchor_milli) != xyz(boundary)
            || socket.facing != author.facing
        {
            return Err("stair socket does not match registered room opening");
        }
        let (dx, dy) = match socket.facing {
            Facing::North => (0, -1),
            Facing::South => (0, 1),
            Facing::West => (-1, 0),
            Facing::East => (1, 0),
        };
        let anchor = &socket.boundary_anchor_milli;
        if !(0..=5000).contains(&inward)
            || xyz(&author.position_milli)
                != [anchor.x - dx * inward, anchor.y - dy * inward, anchor.z]
            || xyz(&l.point) != xyz(&author.position_milli)
        {
            return Err("stair landing does not match registered inward stand point");
        }
        let direction = if from { (dx, dy) } else { (-dx, -dy) };
        if direction != tangent {
            return Err("stair must depart and arrive along registered opening normals");
        }
        Ok(l.clone())
    };
    if generated.supports.len() < 3 {
        return Err("stair requires flat landings".into());
    }
    let tangent = |s: &StairStrip| (s.to.x.cmp(&s.from.x) as i64, s.to.y.cmp(&s.from.y) as i64);
    let from = bind(generated.from, tangent(&generated.supports[0]), true)?;
    let to = bind(
        generated.to,
        tangent(generated.supports.last().unwrap()),
        false,
    )?;
    BakedStair::bake(
        map,
        StairProposal {
            id: generated.id,
            from,
            to,
            supports: generated.supports,
            headroom_milli: generated.headroom_milli,
        },
        limits,
    )
}

#[derive(Clone, Copy, Debug)]
pub struct BakeLimits {
    /// Value from the selected server movement profile, never the proposal.
    pub max_grade_permille: u16,
    /// Geometry policy for boundary-to-standing offset; old proposals used zero.
    pub landing_inset_milli: u16,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Facing {
    North,
    South,
    East,
    West,
}

#[derive(Clone, Debug)]
pub struct RegisteredSocket {
    pub landing: Landing,
    pub boundary_anchor_milli: Point,
    pub facing: Facing,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedStair {
    id: String,
    kind: String,
    mode: String,
    direction: String,
    from: GeneratedSocket,
    to: GeneratedSocket,
    width_milli: i64,
    headroom_milli: i64,
    centerline_milli: Vec<Point>,
    supports: Vec<StairStrip>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeneratedSocket {
    room_id: String,
    floor_id: String,
    socket_id: String,
    position_milli: Point,
    boundary_anchor_milli: Option<Point>,
    facing: Facing,
}
