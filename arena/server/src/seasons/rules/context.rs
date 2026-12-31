use super::super::{
    sight::Sight,
    world::{Preset, World},
};
use super::Job;
use serde_json::{Value, json};
use skyscraper_arena_server::script_state::{MAX_MEMORY_BYTES, MAX_TASK_PATCHES};

impl Job<'_> {
    pub(super) fn request(self, world: &World, sight: &Sight<'_>) -> Value {
        let tick = world.tick;
        let bundle = &self.program.script.bundle;
        let preset = match self.team.player.plan.preset {
            Preset::Gather => "gather",
            Preset::Expand => "explore",
            Preset::Defend => "defend",
        };
        // Keep the season State fields, including home and the original plan.
        let mut player = json!(self.team.player);
        player["objective"] = self.team.current_objective(&world.season, tick);
        player["phase"] = json!(world.phase());
        player["name"] = json!(self.owner);
        player["ink"] = self.team.ink.status();
        player["rule"] = json!({"preset": preset, "retreatHp": 35});
        player["script"] = json!({
            "sourceHash": bundle["sourceHash"],
            "entry": bundle["entry"].as_str().unwrap_or("main.ts"),
            "publishedAtTick": self.program.published,
        });

        let mut squad = Vec::new();
        let mut actors = Vec::new();
        let mut enemies = Vec::new();
        for actor in &sight.actors {
            let mut view = json!(actor);
            if actor.hall_step.is_some() {
                let point = actor.hall_position();
                view["hallPosition"] = json!(point);
                view["hallSurface"] = json!(super::super::hall::walk::surface(point));
            }
            let guard = actor.role == "guard";
            view["appearance"] = json!({
                "outfit": if guard { "warden" } else { "scholar" },
                "hair": "midnight",
                "weapon": guard,
            });
            if actor.owner == self.owner && self.team.actors.contains(&actor.id) {
                squad.push(view.clone());
            } else if actor.owner != self.owner {
                let p = actor.hall_position();
                let mut enemy = json!({"id":actor.id,"roomId":actor.room_id,"hp":actor.hp,
                    "maxHp":actor.max_hp,"worldPosition":{"x":p.x,"y":p.y},"state":actor.state});
                if actor.owner == super::super::pve::OWNER {
                    enemy["pve"] = json!(true);
                    enemy["speedMilli"] = json!(world.pve_speed(actor));
                }
                enemies.push(enemy);
            }
            actors.push(view);
        }

        let mut rooms = Vec::new();
        let mut buildings = Vec::new();
        for room in &sight.rooms {
            let mut view = json!(room);
            view["name"] = json!(room.id);
            view["enemyHp"] = json!(0); // No aggregate room intel. Use visible enemies.
            rooms.push(view);
            if room.tower > 0
                && let Some(owner) = room.owner
            {
                buildings.push(json!({
                    "id": room.id, "roomId": room.id, "owner": owner,
                    "kind": "tower", "hp": room.tower, "maxHp": 100,
                }));
            }
        }

        // Neither the project files nor the source map are runner inputs.
        let mut request = json!({
            "bundle": {"sourceHash": bundle["sourceHash"], "code": bundle["code"]},
            "context": {
                "tick": tick,
                "player": player,
                "squad": {"actors": squad},
                "world": {"rooms": rooms, "actors": actors, "buildings": buildings, "enemies": enemies,
                    "economy": self.team.economy_view(), "pages":world.pages_view(self.owner),
                    "blink":world.blink_view(self.owner)},
                "memory": self.program.memory,
                "tasks": self.team.task_view(None),
                "limits": {
                    "maxIntents": self.max_intents(),
                    "maxTaskPatches": MAX_TASK_PATCHES,
                    "maxLogEntries": 32,
                    "maxMemoryBytes": MAX_MEMORY_BYTES,
                    "remainingBudgetTokens": 10000,
                },
            }
        });
        if let Some(bolt) = world.bolt_view(self.owner) {
            request["context"]["world"]["folioBolt"] = bolt;
        }
        if world.nets.is_some() {
            request["context"]["world"]["slowNet"] = world.net_view(self.owner);
        }
        request
    }
}
