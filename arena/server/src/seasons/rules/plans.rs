//! A plan survives a program switch. It records player intent, never a command.
use super::{
    super::{hex::Hex, sight::Sight},
    Job, Team,
};
use serde_json::{Value, json};
use skyscraper_arena_server::script_state::{TaskQueue, apply_task_patches};

impl Job<'_> {
    pub(super) fn plan(
        self,
        sight: &Sight<'_>,
        patch: Option<&Value>,
    ) -> Result<Option<TaskQueue>, String> {
        let Some(patch) = patch else { return Ok(None) };
        let patches = patch.as_array().ok_or("taskPatches must be an array")?;
        if patches.is_empty() {
            return Ok(None);
        }
        let mut next = self.team.tasks.clone();
        apply_task_patches(
            &mut next,
            patches,
            |id, room| {
                self.team.actors.iter().any(|a| a == id)
                    && Hex::try_from(room.to_owned())
                        .is_ok_and(|at| sight.rooms.iter().any(|r| r.id == at))
            },
            self.program.script.bundle["sourceHash"].as_str(),
            sight.tick,
        )?;
        Ok(Some(next))
    }
}

impl Team {
    pub(in crate::seasons) fn task_view(&self, draft: Option<&TaskQueue>) -> Value {
        let queue = draft.unwrap_or(&self.tasks);
        json!({"items":queue.values().collect::<Vec<_>>()})
    }

    pub(in crate::seasons) fn task_changes(&self, next: &TaskQueue) -> Option<Value> {
        let mut upserted = 0;
        let mut blocked = 0;
        for (key, item) in next {
            if self.tasks.get(key) != Some(item) {
                upserted += 1;
                if item["status"] == "blocked" {
                    blocked += 1;
                }
            }
        }
        let removed = self
            .tasks
            .keys()
            .filter(|key| !next.contains_key(*key))
            .count();
        (upserted + removed > 0)
            .then(|| json!({"upserted":upserted,"removed":removed,"blocked":blocked}))
    }
}
