//! Stateless tower floor windows. No session, camera or discovery order in the seed.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[cfg(test)]
mod tests;

impl Map {
    pub fn route(&self, from: &str, to: &str) -> Result<Vec<String>, String> {
        let known = |id: &str| self.rooms.iter().any(|room| room.id == id);
        if !known(from) || !known(to) {
            return Err("unknown room".into());
        }
        crate::travel_map::ordinary_route(
            from,
            to,
            self.links
                .iter()
                .map(|link| (link.from.as_str(), link.to.as_str())),
        )
    }
}

const LIMIT: i32 = 100_000;
const MAX_ROOMS: usize = 4096;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub recipe: Recipe,
    pub seed: Seed,
    #[serde(default)]
    pub floor: u8,
    pub bounds: Bounds,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Seed {
    Number(u32),
    Hex(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Recipe {
    pub version: u8,
    pub fixed: Vec<Fixed>,
    pub start_radius: u32,
    pub kinds: Vec<String>,
    #[serde(default = "full_grid", skip_serializing_if = "is_full_grid")]
    pub extra_links_pct: u8,
}

fn full_grid() -> u8 {
    100
}

fn is_full_grid(pct: &u8) -> bool {
    *pct == full_grid()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fixed {
    #[serde(default)]
    pub floor: u8,
    pub x: i32,
    pub y: i32,
    pub kind: String,
    pub floor_half_size: u8,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u16,
    pub height: u16,
}

#[derive(Debug, Serialize)]
pub struct Map {
    pub version: &'static str,
    pub units: &'static str,
    pub floor: u8,
    pub rooms: Vec<Room>,
    pub links: Vec<Link>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub zone: &'static str,
    pub kind: String,
    pub center: Point,
    pub floor_half_size: u8,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Link {
    pub from: String,
    pub to: String,
    pub points: [Point; 2],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

// Tower v1 named streams. Reject the incomplete last bucket before reducing.
fn sample(seed: &str, key: &str, stream: &str, count: usize) -> usize {
    let range = 1u64 << 32;
    let ceiling = range - range % count as u64;
    for counter in 0u64.. {
        let bytes = serde_json::to_vec(&(seed, "layout", "room-v1", key, 0, stream, counter))
            .expect("tuple of strings and integers");
        let hash = Sha256::digest(bytes);
        let value = u32::from_be_bytes(hash[..4].try_into().unwrap());
        if u64::from(value) < ceiling {
            return value as usize % count;
        }
    }
    unreachable!()
}

fn valid_kind(kind: &str) -> bool {
    !kind.trim().is_empty() && kind.len() <= 64 && !kind.chars().any(char::is_control)
}

// An undirected grid edge has exactly one endpoint farther from the origin.
// Its floor-qualified coordinate ID and the axis uniquely name the edge,
// independent of which endpoint was visited first or which window contains it.
fn keep_road(seed: &str, a: &Room, b: &Room, pct: u8) -> bool {
    if pct == 100 {
        return true;
    }
    let distance = |r: &Room| r.x.abs() + r.y.abs();
    let child = if distance(a) > distance(b) { a } else { b };
    let along_x = a.x != b.x;
    // On either axis the only inward edge is mandatory. Else both inward
    // candidates consult the same axis draw, even if one is outside the window.
    let parent_along_x =
        child.y == 0 || (child.x != 0 && sample(seed, &child.id, "parent-axis", 2) == 0);
    if along_x == parent_along_x {
        return true;
    }
    let stream = if along_x { "extra-x" } else { "extra-y" };
    pct != 0 && sample(seed, &child.id, stream, 100) < usize::from(pct)
}

impl Request {
    pub fn generate(&self) -> Result<Map, &'static str> {
        let seed = match &self.seed {
            Seed::Number(n) => format!("{n:016x}"),
            Seed::Hex(s) if s.len() == 16 && s.bytes().all(|b| b.is_ascii_hexdigit()) => {
                s.to_ascii_lowercase()
            }
            _ => return Err("seed must be uint32 or 16 hex digits"),
        };
        let recipe = &self.recipe;
        if recipe.extra_links_pct > 100 {
            return Err("extraLinksPct must be an integer in 0..100");
        }
        if recipe.version != 1 || recipe.start_radius > LIMIT as u32 || self.floor > 5 {
            return Err("expected version 1, startRadius <= 100000 and floor 0..5");
        }
        let b = self.bounds;
        let count = usize::from(b.width) * usize::from(b.height);
        let valid_axis =
            |start: i32, len: u16| start >= -LIMIT && start <= LIMIT + 1 - i32::from(len);
        if !(1..=MAX_ROOMS).contains(&count)
            || !valid_axis(b.x, b.width)
            || !valid_axis(b.y, b.height)
        {
            return Err("bounds must cover 1..4096 rooms within +/-100000");
        }
        if !(1..=256).contains(&recipe.kinds.len()) || !recipe.kinds.iter().all(|k| valid_kind(k)) {
            return Err("kinds must contain 1..256 nonblank names of at most 64 bytes");
        }
        if recipe.fixed.len() > MAX_ROOMS {
            return Err("too many fixed rooms");
        }
        let mut fixed = BTreeMap::new();
        for f in &recipe.fixed {
            if f.floor > 5
                || !valid_axis(f.x, 1)
                || !valid_axis(f.y, 1)
                || !valid_kind(&f.kind)
                || !(1..=3).contains(&f.floor_half_size)
            {
                return Err("invalid fixed room");
            }
            if fixed.insert((f.floor, f.x, f.y), f).is_some() {
                return Err("duplicate fixed room");
            }
        }

        let floor = self.floor;
        let mut rooms = Vec::with_capacity(count);
        for y in b.y..b.y + i32::from(b.height) {
            for x in b.x..b.x + i32::from(b.width) {
                let id = if floor == 0 {
                    format!("pcg:{x}:{y}")
                } else {
                    format!("pcg:F{floor}:{x}:{y}")
                };
                let (zone, kind, floor_half_size) = match fixed.get(&(floor, x, y)) {
                    Some(f) => ("fixed", f.kind.clone(), f.floor_half_size),
                    None => {
                        let zone = if x.unsigned_abs().max(y.unsigned_abs()) <= recipe.start_radius
                        {
                            "start"
                        } else {
                            "explore"
                        };
                        let key = format!("{zone}/{id}");
                        let index = sample(&seed, &key, "kind", recipe.kinds.len());
                        let half = 2 + sample(&seed, &key, "size", 2) as u8;
                        (zone, recipe.kinds[index].clone(), half)
                    }
                };
                rooms.push(Room {
                    id,
                    x,
                    y,
                    zone,
                    kind,
                    floor_half_size,
                    center: Point { x: 8 * x, y: 8 * y },
                });
            }
        }
        // East then south, once per undirected ordinary road. No dangling endpoints.
        let mut links = Vec::with_capacity(2 * count);
        let width = usize::from(b.width);
        for (i, room) in rooms.iter().enumerate() {
            let mut connect = |other: &Room| {
                if !keep_road(&seed, room, other, recipe.extra_links_pct) {
                    return;
                }
                links.push(Link {
                    from: room.id.clone(),
                    to: other.id.clone(),
                    points: [room.center, other.center],
                })
            };
            if i % width + 1 < width {
                connect(&rooms[i + 1]);
            }
            if i + width < count {
                connect(&rooms[i + width]);
            }
        }
        Ok(Map {
            version: "library-v5.0",
            units: "tile",
            floor,
            rooms,
            links,
        })
    }
}
