//! Narrow, read-only projection of /replay/timeline. No private rule history.
use serde::Deserialize;
#[cfg(test)]
#[path = "tests.rs"]
mod tests;

#[derive(Deserialize)]
pub struct Timeline {
    frames: Vec<Frame>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    operation_index: u64,
    snapshot: Snapshot,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    simulation_version: u32,
    tick: u32,
    tick_duration_ms: u32,
    actors: Vec<Unit>,
    enemies: Vec<Unit>,
    rooms: Vec<RoomId>,
    world_map: WorldMap,
    tactics: Tactics,
    events: Vec<Event>,
}
#[derive(Deserialize)]
struct RoomId {
    id: String,
}
#[derive(Deserialize)]
struct WorldMap {
    rooms: Vec<Floor>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Floor {
    id: String,
    center: Point,
    floor_half_size: u32,
}
#[derive(Clone, Copy, Deserialize, Debug, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Unit {
    id: String,
    room_id: String,
    hp: u32,
    world_position: Point,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tactics {
    actor_states: Vec<State>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    actor_id: String,
    weapon: String,
    cast: Option<Cast>,
    recovery: Option<Recovery>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cast {
    skill_id: String,
    target_id: String,
    started_tick: u32,
    release_tick: u32,
    ends_tick: u32,
}
#[derive(Deserialize)]
struct Recovery {
    phase: String,
}
#[derive(Deserialize)]
struct Event {
    tick: u32,
    tactical: Option<Tactical>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tactical {
    actor_id: String,
    target_id: String,
    action: String,
    phase: String,
    target_position: Option<Point>,
    values: Values,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Values {
    hp_before: Option<u32>,
    hp_after: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Charge(f32),
    Strike(Point, f32),
    Break(f32),
    Recover,
    Idle,
}

#[derive(Debug)]
pub struct Sample {
    pub actor: Point,
    pub target: Point,
    pub hp: u32,
    pub phase: Phase,
    pub down: bool,
}

pub struct Track {
    frames: Vec<Frame>,
    actor: String,
    target: String,
    room: String,
    pub half: f32,
    pub start: u32,
    pub end: u32,
    pub tick_ms: u32,
    release: u32,
}

impl Timeline {
    /// Pick one accepted cast, never infer one from the requested command.
    pub fn first_cast(mut self) -> Option<Track> {
        self.frames
            .sort_by_key(|f| (f.snapshot.tick, f.operation_index));
        for frame in &self.frames {
            let s = &frame.snapshot;
            if s.simulation_version != 8 || s.tick_duration_ms == 0 {
                continue;
            }
            for state in &s.tactics.actor_states {
                let Some(cast) = &state.cast else { continue };
                if cast.started_tick != s.tick
                    || cast.skill_id != "ink-strike"
                    || state.weapon != "staff"
                    || cast.release_tick <= s.tick
                    || cast.ends_tick <= cast.release_tick
                {
                    continue;
                }
                let actor = s.actors.iter().find(|a| a.id == state.actor_id)?;
                let floor = s.world_map.rooms.iter().find(|r| r.id == actor.room_id)?;
                return Some(Track {
                    actor: state.actor_id.clone(),
                    target: cast.target_id.clone(),
                    room: actor.room_id.clone(),
                    half: floor.floor_half_size as f32 + 0.5,
                    start: s.tick,
                    release: cast.release_tick,
                    end: (cast.ends_tick + 1).min(self.frames.last()?.snapshot.tick),
                    tick_ms: s.tick_duration_ms,
                    frames: self.frames,
                });
            }
        }
        None
    }
}

impl Track {
    /// t is a fractional simulation tick. Missing frames stay blank, not held.
    pub fn sample(&self, t: f32) -> Option<Sample> {
        let tick = t.floor() as u32;
        if tick < self.start || tick > self.end {
            return None;
        }
        let s = &self
            .frames
            .iter()
            .rev()
            .find(|f| f.snapshot.tick == tick)?
            .snapshot;
        if s.simulation_version != 8 || !s.rooms.iter().any(|r| r.id == self.room) {
            return None;
        }
        let floor = s.world_map.rooms.iter().find(|r| r.id == self.room)?;
        let local = |p: Point| {
            let p = Point {
                x: p.x - floor.center.x,
                y: p.y - floor.center.y,
            };
            (p.x.abs().max(p.y.abs()) <= self.half).then_some(p)
        };
        let a = s
            .actors
            .iter()
            .find(|a| a.id == self.actor && a.room_id == self.room)?;
        let b = s
            .enemies
            .iter()
            .find(|b| b.id == self.target && b.room_id == self.room)?;
        let state = s
            .tactics
            .actor_states
            .iter()
            .find(|a| a.actor_id == self.actor)?;
        let mut sample = Sample {
            actor: local(a.world_position)?,
            target: local(b.world_position)?,
            hp: b.hp,
            phase: Phase::Idle,
            down: state.recovery.as_ref().is_some_and(|r| r.phase == "downed"),
        };

        // Only the original actor/target window can end this particular chant.
        // A later heavy hit during recovery cannot undo a settled release.
        let terminal = s
            .events
            .iter()
            .filter_map(|e| {
                let action = e.tactical.as_ref()?;
                (e.tick >= self.start
                    && e.tick <= tick.min(self.release)
                    && action.action == "cast"
                    && action.actor_id == self.actor
                    && action.target_id == self.target
                    && matches!(action.phase.as_str(), "interrupted" | "released"))
                .then_some((e.tick, action))
            })
            .min_by_key(|(tick, action)| (*tick, action.phase != "interrupted"));
        let elapsed = t.fract() * self.tick_ms as f32;
        if let Some((at, action)) = terminal {
            if at != tick {
                if state.recovery.is_some() || state.cast.is_some() {
                    sample.phase = Phase::Recover;
                }
            } else if action.phase == "interrupted" {
                sample.phase = if elapsed < 250. {
                    Phase::Break(elapsed / 250.)
                } else {
                    Phase::Recover
                };
            } else if at == self.release
                && elapsed < 500.
                && let Some((before, after)) = action.values.hp_before.zip(action.values.hp_after)
                && before > after
                && let Some(impact) = action.target_position.and_then(local)
            {
                sample.phase = Phase::Strike(impact, elapsed / 500.);
            }
        } else if !sample.down
            && a.hp > 0
            && state.weapon == "staff"
            && state.recovery.is_none()
            && tick < self.release
            && state.cast.as_ref().is_some_and(|c| {
                c.started_tick == self.start
                    && c.target_id == self.target
                    && c.skill_id == "ink-strike"
            })
        {
            sample.phase =
                Phase::Charge((t - self.start as f32) / (self.release - self.start) as f32);
        }
        Some(sample)
    }
}
