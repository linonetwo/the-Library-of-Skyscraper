use super::super::{
    economy::Tech,
    hall::walk::Landing,
    hex::Hex,
    orders::{Order, selected},
    rules::Outcome,
    schedule::Phase,
    world::{Actor, Plan, World},
};
use serde::{Deserialize, Serialize};
use skyscraper_arena_server::ScriptAction;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Source {
    Preset {
        plan: Plan,
    },
    Script {
        source_hash: Option<String>,
        published_at_tick: u64,
    },
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Frame {
    pub tick: u64,
    phase: Phase,
    pub settled: bool,
    source: Source,
    failure: Option<String>,
    score_before: u32,
    score_after: u32,
    score_delta: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    spell: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    bolt_events: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    task_changes: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    page_receipts: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    facility_receipts: Vec<super::facilities::Receipt>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    income_skips_omitted: Option<usize>,
    actors: [Member; 3],
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    hp: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hall_position: Option<skyscraper_arena_server::Point3Milli>,
    room_id: Hex,
    cargo: u32,
    state: String,
    revive_at: Option<u64>,
}

impl From<&Actor> for Snapshot {
    fn from(a: &Actor) -> Self {
        Self {
            hp: a.hp,
            hall_position: a.hall_step.map(|_| a.hall_position()),
            room_id: a.room_id,
            cargo: a.cargo,
            state: a.state.clone(),
            revive_at: a.revive_at,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Member {
    actor_id: String,
    intent: Option<Intent>,
    priority: Option<f64>,
    blocked_reason: Option<String>,
    before: Snapshot,
    hp_after_combat: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pve_hit: Option<serde_json::Value>,
    after: Snapshot,
}

impl Frame {
    pub(super) fn tracks_flight(&self) -> bool {
        !self.bolt_events.is_empty() || self.actors.iter().any(|m|
            matches!(&m.intent,Some(Intent::Cast{target_id}) if target_id.starts_with("pve:")))
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Intent {
    Wait,
    Move { room_id: Hex },
    Climb { target: Landing },
    Gather,
    Deliver,
    Attack { target_id: String },
    Cast { target_id: String },
    Channel,
    Claim { room_id: Hex },
    Build { room_id: Hex },
    Repair { building_id: Hex },
    LoadForStudy { room_id: Hex, tech: Tech },
    Study { room_id: Hex, tech: Tech },
    ScanShelf { shelf_id: Hex },
    IdentifyShelf { shelf_id: Hex },
    InvokePage { shelf_id: Hex },
}

impl Intent {
    fn adopted(order: &Order, here: Hex) -> Self {
        use crate::seasons::pages::Operation;
        match order {
            Order::Page(id, op) => match op {
                Operation::ScanShelf => Self::ScanShelf { shelf_id: *id },
                Operation::IdentifyShelf => Self::IdentifyShelf { shelf_id: *id },
                Operation::InvokePage { .. } => Self::InvokePage { shelf_id: *id },
            },
            Order::Wait => Self::Wait,
            Order::Move(to) => Self::Move { room_id: *to },
            Order::Climb(target) => Self::Climb { target: *target },
            Order::Gather => Self::Gather,
            Order::Deliver => Self::Deliver,
            Order::Attack(id) => Self::Attack {
                target_id: id.clone(),
            },
            Order::Cast(id) => Self::Cast {
                target_id: id.clone(),
            },
            Order::Channel => Self::Channel,
            Order::Claim => Self::Claim { room_id: here },
            Order::Build => Self::Build { room_id: here },
            Order::Repair => Self::Repair { building_id: here },
            Order::LoadForStudy(room, tech) => Self::LoadForStudy {
                room_id: *room,
                tech: *tech,
            },
            Order::Study(room, tech) => Self::Study {
                room_id: *room,
                tech: *tech,
            },
        }
    }

    // The visibility check passed but a local-only action became Wait in orders.
    // Store canonical, bounded room IDs, never the raw script payload.
    fn rejected(action: &ScriptAction) -> Option<Self> {
        match action {
            ScriptAction::Claim { room_id } => Some(Self::Claim {
                room_id: room_id.clone().try_into().ok()?,
            }),
            ScriptAction::Build { room_id, .. } => Some(Self::Build {
                room_id: room_id.clone().try_into().ok()?,
            }),
            ScriptAction::Repair { building_id } => Some(Self::Repair {
                building_id: building_id.clone().try_into().ok()?,
            }),
            _ => None,
        }
    }
}

impl Member {
    fn begin(actor: &Actor, order: Option<&Order>, script: Option<&Outcome>) -> Self {
        let choice = script.and_then(|outcome| selected(actor, &outcome.intents));
        let rejected = match (order, choice) {
            (Some(Order::Wait), Some(i)) => Intent::rejected(&i.action),
            _ => None,
        };
        let blocked_reason = if order.is_none() {
            Some("downed".into())
        } else if rejected.is_some() {
            Some("notAtTarget".into())
        } else {
            None
        };
        Self {
            actor_id: actor.id.clone(),
            intent: rejected.or_else(|| order.map(|o| Intent::adopted(o, actor.room_id))),
            priority: order.and(choice).map(|i| i.priority),
            blocked_reason,
            before: actor.into(),
            pve_hit: None,
            hp_after_combat: actor.hp,
            after: Snapshot::default(),
        }
    }
}

/// Ephemeral evidence for the current turn only. No world clone, runner memory,
/// source project, observation, opponent snapshot or losing priority candidates.
pub(crate) struct Turn(Vec<(String, Frame)>);

impl Turn {
    pub fn begin(
        world: &World,
        scripts: &BTreeMap<String, Outcome>,
        orders: &BTreeMap<String, Order>,
    ) -> Self {
        let mut frames = Vec::with_capacity(world.teams.len());
        for (owner, team) in &world.teams {
            let script = scripts.get(owner);
            let source = match (&team.program, script) {
                (Some(p), Some(_)) => Source::Script {
                    source_hash: p.script.bundle["sourceHash"].as_str().map(str::to_owned),
                    published_at_tick: p.published,
                },
                _ => Source::Preset {
                    plan: team.player.plan,
                },
            };
            let actors = team
                .actors
                .each_ref()
                .map(|id| Member::begin(&world.actors[id], orders.get(id), script));
            frames.push((
                owner.clone(),
                Frame {
                    tick: world.tick,
                    phase: world.phase(),
                    settled: false,
                    source,
                    failure: script.and_then(|s| s.error.clone()),
                    score_before: team.player.score,
                    score_after: 0,
                    score_delta: 0,
                    spell: None,
                    bolt_events: Vec::new(),
                    page_receipts: Vec::new(),
                    facility_receipts: Vec::new(),
                    income_skips_omitted: None,
                    task_changes: script
                        .and_then(|s| s.tasks.as_ref())
                        .and_then(|next| team.task_changes(next)),
                    actors,
                },
            ));
        }
        Self(frames)
    }

    pub fn after_combat(&mut self, world: &World, blocked: BTreeMap<String, &'static str>) {
        let hits = world
            .resource_pve
            .as_ref()
            .map(|_| world.impacts.guard_hits())
            .unwrap_or_default();
        for (_, frame) in &mut self.0 {
            for a in &mut frame.actors {
                if let Some((source, damage)) = hits.get(a.actor_id.as_str()) {
                    a.pve_hit = Some(serde_json::json!({"source":source,"damage":damage}));
                }
                a.hp_after_combat = world.actors[&a.actor_id].hp;
                if matches!(
                    a.intent,
                    Some(Intent::Attack { .. } | Intent::Cast { .. } | Intent::Channel)
                ) {
                    // A fatal hit does not cancel the victim's simultaneous attack.
                    a.blocked_reason = blocked.get(&a.actor_id).map(|&r| r.into());
                } else if a.before.hp > 0 && a.hp_after_combat == 0 {
                    a.blocked_reason = Some("downedInCombat".into());
                }
            }
        }
    }

    pub(in crate::seasons) fn finish(self, world: &mut World, mut result: super::Settlement) {
        let settled = world.phase() == Phase::Settled;
        for (owner, mut frame) in self.0 {
            for a in &mut frame.actors {
                if let Some(&reason) = result.blocked.get(&a.actor_id) {
                    a.blocked_reason = Some(reason.into());
                }
                a.after = (&world.actors[&a.actor_id]).into();
            }
            // This decision's results settle at tick + 1. An earlier arrow may
            // land on the same turn that the caster starts another action.
            frame.bolt_events = world.bolt_receipts(&owner, world.tick);
            let team = world.teams.get_mut(&owner).unwrap();
            if let Some(batch) = result.receipts.remove(&owner) {
                frame.facility_receipts = batch.rows;
                frame.income_skips_omitted = (batch.omitted > 0).then_some(batch.omitted);
            }
            frame.settled = settled;
            frame.spell = team.ink.receipt(world.tick);
            if team
                .pages
                .receipts
                .first()
                .is_some_and(|r| r["tick"] == frame.tick)
            {
                frame.page_receipts.clone_from(&team.pages.receipts);
            }
            frame.score_after = team.player.score;
            frame.score_delta = i64::from(frame.score_after) - i64::from(frame.score_before);
            team.timeline.push(frame);
        }
    }
}
