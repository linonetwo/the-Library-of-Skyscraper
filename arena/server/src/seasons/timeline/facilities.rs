//! Private evidence in logistics queue order. Never reconstruct changes from
//! the final site: a tower can fall, change hands and be rebuilt in one turn.
use super::super::{
    hex::Hex,
    world::{Actor, Site},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Siege,
    Claim,
    Build,
    Repair,
    IncomeSkipped,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Reason {
    TowerDamaged,
    TowerDestroyed,
    Captured,
    Built,
    Repaired,
    Unguarded,
    Contested,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Receipt {
    tick: u64,
    room_id: Hex,
    action: Action,
    reason: Reason,
    #[serde(skip_serializing_if = "Option::is_none")]
    actor_id: Option<String>,
    owner_before: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    owner_after: Option<String>,
    tower_before: u32,
    tower_after: u32,
    spent_materials: u32,
}

#[derive(Default)]
pub(in crate::seasons) struct Settlement {
    pub blocked: BTreeMap<String, &'static str>,
    pub(super) receipts: BTreeMap<String, Batch>,
}

#[derive(Default)]
pub(super) struct Batch {
    pub rows: Vec<Receipt>,
    pub omitted: usize,
    skipped: usize,
}

impl Settlement {
    fn batch(&mut self, owner: &str) -> &mut Batch {
        self.receipts.entry(owner.to_owned()).or_default()
    }

    pub fn changed(
        &mut self,
        tick: u64,
        actor: &Actor,
        site: &Site,
        owner_before: Option<String>,
        tower_before: u32,
        spent_materials: u32,
    ) {
        let (action, reason) = if owner_before != site.owner {
            (Action::Claim, Reason::Captured)
        } else if site.tower < tower_before {
            (
                Action::Siege,
                if site.tower == 0 {
                    Reason::TowerDestroyed
                } else {
                    Reason::TowerDamaged
                },
            )
        } else if site.tower == tower_before {
            return;
        } else if tower_before == 0 {
            (Action::Build, Reason::Built)
        } else {
            (Action::Repair, Reason::Repaired)
        };
        let row = Receipt {
            tick,
            room_id: actor.room_id,
            action,
            reason,
            actor_id: Some(actor.id.clone()),
            owner_before,
            owner_after: site.owner.clone(),
            tower_before,
            tower_after: site.tower,
            spent_materials,
        };
        // The old owner knows its own damage/loss, not who was in the room.
        if let Some(old) = row.owner_before.as_deref().filter(|id| *id != actor.owner) {
            let mut loss = row.clone();
            loss.actor_id = None;
            if matches!(action, Action::Claim) {
                loss.owner_after = None;
            }
            self.batch(old).rows.push(loss);
        }
        self.batch(&actor.owner).rows.push(row);
    }

    pub fn skipped(&mut self, tick: u64, room_id: Hex, owner: &str, tower: u32, unguarded: bool) {
        // Bound recurring reports for abandoned land separately from actual mutations.
        let batch = self.batch(owner);
        if batch.skipped >= 16 {
            batch.omitted += 1;
            return;
        }
        batch.skipped += 1;
        batch.rows.push(Receipt {
            tick,
            room_id,
            action: Action::IncomeSkipped,
            reason: if unguarded {
                Reason::Unguarded
            } else {
                Reason::Contested
            },
            actor_id: None,
            owner_before: Some(owner.to_owned()),
            owner_after: Some(owner.to_owned()),
            tower_before: tower,
            tower_after: tower,
            spent_materials: 0,
        });
    }
}
