use super::{EXPERIMENT, Entry, Hex, Operation, PERIOD, World, json};
use crate::seasons::world::{Actor, Team};
use sha2::{Digest, Sha256};

impl Entry {
    fn discover(season: &str, room: Hex, tick: u64) -> Self {
        let issue = tick / PERIOD;
        let label = format!("{season}/{}/{issue}", String::from(room));
        let [a, b, c, d, ..]: [u8; 32] = Sha256::digest(label.as_bytes()).into();
        Self {
            key: format!("7·水 / β {a:02x}{b:02x}·{c:02x}{d:02x}"),
            expires: (issue + 1) * PERIOD,
            identified: None,
        }
    }
}

fn apply(
    season: &str,
    actor: &mut Actor,
    team: &mut Team,
    tick: u64,
    operation: &Operation,
) -> Result<u32, &'static str> {
    let room = actor.room_id;
    let book = &mut team.pages.known;
    book.retain(|_, entry| entry.expires > tick);
    if *operation == Operation::ScanShelf {
        book.entry(room)
            .or_insert_with(|| Entry::discover(season, room, tick));
        return Ok(0);
    }
    let entry = book.get_mut(&room).ok_or("scanRequired")?;
    match operation {
        Operation::IdentifyShelf if entry.identified.is_some() => Ok(0),
        Operation::IdentifyShelf => {
            if actor.cargo < EXPERIMENT {
                return Err("cargo");
            }
            actor.cargo -= EXPERIMENT;
            entry.identified = Some(tick);
            Ok(0)
        }
        Operation::InvokePage { key } => {
            if key != &entry.key {
                return Err("pageChanged");
            }
            if entry.identified.is_none() {
                return Err("identifyRequired");
            }
            if actor.cargo == 0 {
                return Err("cargo");
            }
            let amount = entry.output(tick);
            team.economy.produce_supplies(amount)?;
            actor.cargo -= 1;
            Ok(amount)
        }
        Operation::ScanShelf => unreachable!(),
    }
}

impl World {
    pub(in crate::seasons) fn read_page(
        &mut self,
        id: &str,
        shelf: Hex,
        op: Operation,
    ) -> Option<&'static str> {
        let here = self.actors[id].room_id;
        let at_shelf = here == shelf && self.local_archive(here).is_some();
        let actor = self.actors.get_mut(id).unwrap();
        let team = self.teams.get_mut(&actor.owner).unwrap();
        let before = actor.cargo;
        let result = if at_shelf && actor.at_archive() {
            apply(&self.season.id, actor, team, self.tick, &op)
        } else {
            Err("notAtShelf")
        };
        let reason = result.err();
        let learned = self.blink_book
            && reason.is_none()
            && op == Operation::IdentifyShelf
            && team.ink.discover_blink(self.tick, here);
        let supplies = result.unwrap_or_default();
        let book = &mut team.pages;
        let entry = book.known.get(&shelf).filter(|e| e.expires > self.tick);
        if book
            .receipts
            .first()
            .is_some_and(|r| r["tick"] != self.tick)
        {
            book.receipts.clear();
        }
        let (action, submitted) = match op {
            Operation::ScanShelf => ("scanShelf", None),
            Operation::IdentifyShelf => ("identifyShelf", None),
            Operation::InvokePage { key } => ("invokePage", Some(key)),
        };
        book.receipts.push(json!({"tick":self.tick,"actorId":id,"shelfId":shelf,"action":action,
            "submittedKey":submitted,"recipe":entry.and_then(|e|e.recipe(self.tick)),
            "key":entry.map(|e| &e.key),"expiresAtTick":entry.map(|e|e.expires),
            "blockedReason":reason,"spent":{"cargo":before-actor.cargo,"compute":u32::from(supplies>0)},
            "supplies":supplies, "learnedSkill":learned.then_some("blink")}));
        actor.state = if reason.is_some() {
            "blocked"
        } else {
            "reading"
        }
        .into();
        reason
    }
}
