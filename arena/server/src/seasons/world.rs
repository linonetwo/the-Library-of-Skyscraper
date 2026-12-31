use super::{
    economy::{Economy, Tech},
    hex::Hex,
    schedule::{Phase, Season},
    timeline::Timeline,
};
use serde::{Deserialize, Serialize};
use skyscraper_arena_server::{PublishedScript, ScriptVersionMetadata};
use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Preset {
    #[default]
    Gather,
    Expand,
    Defend,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct Plan {
    pub preset: Preset,
    pub target: Option<Hex>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub study: Option<Tech>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Player {
    pub id: String,
    pub home: Hex,
    pub materials: u32,
    pub score: u32,
    pub plan: Plan,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Event {
    pub tick: u64,
    pub kind: String,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Program {
    pub script: PublishedScript,
    pub published: u64,
    pub last_error: Option<String>,
    pub memory: serde_json::Map<String, serde_json::Value>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub delivered: u32,
    pub captures: u32,
    pub defeats: u32,
    pub control_score: u32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Team {
    pub player: Player,
    #[serde(default)]
    pub(super) timeline: Timeline,
    #[serde(default)]
    pub economy: Economy,
    #[serde(default)]
    pub(super) ink: super::spells::Focus,
    #[serde(default)]
    pub(super) pages: super::pages::Notebook,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(super) tasks: skyscraper_arena_server::script_state::TaskQueue,
    pub actors: [String; 3],
    pub events: VecDeque<Event>,
    pub program: Option<Program>,
    #[serde(default)]
    pub(super) script_health: super::script_health::Health,
    #[serde(default, skip_serializing_if = "VecDeque::is_empty")]
    pub versions: VecDeque<ScriptVersionMetadata>,
    pub report: Report,
    #[serde(default)]
    pub(super) ledger: super::score::Ledger,
    #[serde(default)]
    pub(super) objectives: [super::objectives::Progress; 3],
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub splits: Vec<super::archive::Split>,
    // Only protects in-flight compiles. No request survives a restart.
    #[serde(skip)]
    publication: AtomicU64,
}

impl Team {
    pub fn next_publication(&self) -> u64 {
        self.publication.fetch_add(1, Ordering::Relaxed) + 1
    }

    pub fn is_current(&self, revision: u64) -> bool {
        self.publication.load(Ordering::Relaxed) == revision
    }

    pub fn record(&mut self, tick: u64, kind: &str, message: impl Into<String>) {
        if self.events.len() >= 40 {
            self.events.pop_front();
        }
        self.events.push_back(Event {
            tick,
            kind: kind.into(),
            message: message.into(),
        });
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Actor {
    pub id: String,
    pub owner: String,
    pub role: String,
    pub room_id: Hex,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hall_step: Option<usize>,
    // Only mobile guards have a free foot position. Players stay on their route.
    #[serde(
        default,
        rename = "hallPosition",
        skip_serializing_if = "Option::is_none"
    )]
    pub(super) pve_position: Option<skyscraper_arena_server::Point3Milli>,
    // Cached from the world on spawn/restore; not a public actor property.
    #[serde(skip)]
    pub(super) bridge_columns: bool,
    pub hp: u32,
    pub max_hp: u32,
    pub cargo: u32,
    pub cargo_capacity: u32,
    pub state: String,
    pub revive_at: Option<u64>,
}

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
pub struct Site {
    pub owner: Option<String>,
    pub tower: u32,
    pub depleted: u32,
    pub harvested_at: u64,
}

/// Only settled changes to the procedurally generated floor occupy a checkpoint.
#[derive(Debug, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct World {
    pub season: Season,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) blink_book: bool,
    #[serde(default = "super::hall::Layout::legacy")]
    pub(super) layout: super::hall::Layout,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) bridge_columns: bool,
    #[serde(skip)]
    pub(super) impacts: super::hall::impacts::Impacts,
    #[serde(skip)]
    pub(super) halls: super::hall::Cache,
    #[serde(skip)]
    pub(super) casts: super::spells::Cues,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) nets: Option<super::spells::Nets>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) bolts: Option<super::spells::Bolts>,
    pub tick: u64,
    pub teams: BTreeMap<String, Team>,
    pub actors: BTreeMap<String, Actor>,
    pub sites: BTreeMap<Hex, Site>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) resource_pve: Option<super::pve::ResourcePoint>,
    pub tickets: BTreeMap<String, String>,
    #[serde(default)]
    pub fill_at: Option<u64>,
    // Freeze the policy before the first join, including the six-tick fill window.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) frontline_bots: bool,
}

// Let serde handle the normal wire format. Hydrate the actor-local cache
// from a single frozen flag on *every* world restore, before any replay.
impl Serialize for World {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        Self::serialize(self, serializer)
    }
}

impl<'de> Deserialize<'de> for World {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut world = Self::deserialize(deserializer)?;
        for actor in world.actors.values_mut() {
            actor.bridge_columns = world.bridge_columns;
        }
        if world.bolts.as_ref().is_some_and(|b| !b.resumes_in(&world)) {
            return Err(serde::de::Error::custom("incompatible flight checkpoint"));
        }
        Ok(world)
    }
}

impl World {
    pub fn new(season: Season, now: u64) -> Self {
        Self {
            tick: season.tick_at(now),
            blink_book: !season.id.starts_with("official-"),
            layout: Default::default(),
            bridge_columns: true,
            impacts: Default::default(),
            halls: Default::default(),
            casts: Default::default(),
            nets: None,
            bolts: None,
            frontline_bots: season.id.starts_with("short-") && season.minimum_teams > 1,
            season,
            teams: Default::default(),
            actors: Default::default(),
            sites: Default::default(),
            resource_pve: None,
            tickets: Default::default(),
            fill_at: None,
        }
    }

    pub fn phase(&self) -> Phase {
        self.season.phase(self.tick)
    }

    pub fn join(&mut self, ticket: String) -> String {
        if self.teams.is_empty() && self.season.minimum_teams > 1 {
            self.fill_at = Some(self.tick + 6);
        }
        let id = format!("p{}", self.teams.len() + 1);
        self.spawn_team(id.clone());
        self.tickets.insert(ticket, id.clone());
        id
    }

    pub fn spawn_team(&mut self, id: String) {
        let index = self.teams.len();
        let home = Hex::spawn(index);
        let actors = ["scout", "gatherer", "guard"].map(|role| {
            let key = format!("{id}-{role}");
            self.actors.insert(
                key.clone(),
                Actor {
                    id: key.clone(),
                    owner: id.clone(),
                    role: role.into(),
                    room_id: home,
                    hall_step: None,
                    pve_position: None,
                    bridge_columns: self.bridge_columns,
                    hp: 100,
                    max_hp: 100,
                    cargo: 0,
                    cargo_capacity: 10,
                    state: "idle".into(),
                    revive_at: None,
                },
            );
            key
        });
        self.sites.insert(
            home,
            Site {
                owner: Some(id.clone()),
                ..Default::default()
            },
        );
        let mut team = Team {
            timeline: Timeline::new(self.tick),
            economy: Economy::default(),
            ink: Default::default(),
            pages: Default::default(),
            tasks: Default::default(),
            player: Player {
                id: id.clone(),
                home,
                materials: 12,
                score: 0,
                plan: Plan::default(),
            },
            actors,
            events: VecDeque::new(),
            script_health: Default::default(),
            program: None,
            versions: VecDeque::new(),
            report: Report::default(),
            ledger: super::score::Ledger::new(self.tick),
            objectives: Default::default(),
            splits: Vec::new(),
            publication: AtomicU64::new(0),
        };
        team.record(
            self.tick,
            "join",
            format!("小队抵达据点 ({}, {})", home.0, home.1),
        );
        self.teams.insert(id, team);
    }
}
