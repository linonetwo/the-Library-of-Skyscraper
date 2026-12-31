use super::super::{
    economy::Study,
    hex::Hex,
    pages::Invocation,
    sight::{Kind, Sight},
};
use super::{Job, Outcome, World};
use serde::Deserialize;
use serde_json::{Map, Value};
use skyscraper_arena_server::{
    ScriptAction, ScriptIntent, SkillId, script_state::MAX_MEMORY_BYTES,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MemoryPatch {
    #[serde(default)]
    remove: Vec<String>,
    #[serde(default)]
    set: Map<String, Value>,
}

impl Job<'_> {
    pub(super) fn decode_in(
        self,
        world: &World,
        sight: &Sight<'_>,
        response: Value,
    ) -> Result<Outcome, String> {
        // Resolve only IDs already authorized by this immutable observation.
        // Preview uses its own frame here, never the live world's roster.
        let result = self.decode(sight, response)?;
        for intent in &result.intents {
            if let ScriptAction::Cast {
                skill_id: SkillId::FolioBolt,
                target_id,
            } = &intent.action
                && (world.bolts.is_none()
                    || intent.actor_id != self.team.actors[2]
                    || world
                        .bolt_target(&world.actors[&intent.actor_id], target_id)
                        .is_none())
            {
                return Err("unsupported season action or invisible target".into());
            }
        }
        Ok(result)
    }

    pub(super) fn decode(self, sight: &Sight<'_>, mut response: Value) -> Result<Outcome, String> {
        if let Some(failure) = response.get("failure") {
            return Err(failure["message"]
                .as_str()
                .unwrap_or("script execution failed")
                .into());
        }
        let chants = if response["chants"].is_array() {
            serde_json::from_value(response["chants"].take()).map_err(|e| format!("chant: {e}"))?
        } else {
            Vec::new()
        };
        let decision = response
            .get_mut("decision")
            .and_then(Value::as_object_mut)
            .ok_or("missing script decision")?;
        let tasks = self.plan(sight, decision.get("taskPatches"))?;
        let raw = decision.remove("intents").ok_or("missing intents")?;
        if !raw
            .as_array()
            .is_some_and(|items| items.len() <= self.max_intents())
        {
            return Err("invalid intents or too many intents".into());
        }
        let intents: Vec<ScriptIntent> =
            serde_json::from_value(raw).map_err(|e| format!("script intents: {e}"))?;
        for intent in &intents {
            let id = &intent.actor_id;
            let owned = sight
                .actors
                .iter()
                .any(|a| a.owner == self.owner && &a.id == id);
            if !owned || !self.team.actors.contains(id) || !intent.priority.is_finite() {
                return Err("invalid actorId or priority".into());
            }
            if !supported(&intent.action, sight, self.owner) {
                return Err("unsupported season action or invisible target".into());
            }
        }

        // A season-only action, not a new training ScriptAction or SDK task tag.
        // Reserve one actor and one slot before accepting any memory changes.
        let study: Option<Study> = decision
            .remove("study")
            .map(serde_json::from_value)
            .transpose()
            .map_err(|e| format!("study: {e}"))?;
        if let Some(request) = &study
            && (intents.len() >= self.max_intents()
                || !self.team.actors.contains(&request.actor_id)
                || intents
                    .iter()
                    .any(|intent| intent.actor_id == request.actor_id)
                || !sight.rooms.iter().any(|room| {
                    room.id == request.room_id && matches!(room.kind, Kind::Shelf | Kind::Core)
                }))
        {
            return Err("invalid study actor, intent budget or visible shelf".into());
        }

        let invoke: Option<Invocation> = decision
            .remove("invokePage")
            .map(serde_json::from_value)
            .transpose()
            .map_err(|e| format!("invokePage: {e}"))?;
        if let Some(call) = &invoke
            && (intents.len() + usize::from(study.is_some()) >= self.max_intents()
                || !self.team.actors.contains(&call.actor_id)
                || study.as_ref().is_some_and(|s| s.actor_id == call.actor_id)
                || intents.iter().any(|i| i.actor_id == call.actor_id)
                || !sight.rooms.iter().any(|r| r.id == call.shelf_id)
                || call.key.len() > 128)
        {
            return Err("invalid page operation or duplicate assignment".into());
        }
        let memory = match decision.remove("memoryPatch") {
            None => None,
            Some(patch @ Value::Object(_)) => {
                let patch: MemoryPatch =
                    serde_json::from_value(patch).map_err(|e| format!("memoryPatch: {e}"))?;
                let mut memory = self.program.memory.clone();
                for key in patch.remove {
                    memory.remove(&key);
                }
                memory.extend(patch.set);
                let bytes = serde_json::to_vec(&memory).map_err(|e| e.to_string())?;
                if bytes.len() > MAX_MEMORY_BYTES {
                    return Err("memory quota exceeded".into());
                }
                Some(memory)
            }
            Some(_) => return Err("memoryPatch must be an object".into()),
        };
        Ok(Outcome {
            intents,
            chants,
            study,
            invoke,
            memory,
            tasks,
            error: None,
        })
    }
}

// Check the protocol and visibility here; priority, range and costs belong
// to settlement. Never look up a guessed target in the unrestricted world.
fn supported(action: &ScriptAction, sight: &Sight<'_>, owner: &str) -> bool {
    let visible = |id: &str| {
        Hex::try_from(id.to_owned()).is_ok_and(|pos| sight.rooms.iter().any(|room| room.id == pos))
    };
    match action {
        ScriptAction::Climb { edge_id } => {
            super::super::hall::walk::Landing::from_edge(edge_id).is_some()
        }
        ScriptAction::Gather | ScriptAction::Deliver => true,
        ScriptAction::ScanShelf { shelf_id } | ScriptAction::IdentifyShelf { shelf_id } => {
            visible(shelf_id)
        }
        ScriptAction::Move { room_id } | ScriptAction::Claim { room_id } => visible(room_id),
        ScriptAction::Build { room_id, kind } => kind == "tower" && visible(room_id),
        ScriptAction::Repair { building_id } => visible(building_id),
        ScriptAction::Cast {
            skill_id: SkillId::Blink,
            target_id,
        } => target_id.starts_with("hall-step:"),
        ScriptAction::Cast {
            skill_id: SkillId::SlowNet,
            target_id,
        } => target_id.starts_with("net:"),
        ScriptAction::Cast {
            skill_id: SkillId::FolioBolt,
            target_id,
        } => sight
            .actors
            .iter()
            .any(|a| a.owner == super::super::pve::OWNER && a.hp > 0 && &a.id == target_id),
        ScriptAction::Cast { target_id: id, .. } => sight
            .actors
            .iter()
            .any(|a| a.owner != owner && a.owner != super::super::pve::OWNER && &a.id == id),
        ScriptAction::Attack {
            target_id: Some(id),
        } => sight.actors.iter().any(|a| a.owner != owner && &a.id == id),
        _ => false,
    }
}
