use super::{
    disk::Disk,
    schedule::{Phase, Season},
    world::{Report, Team, World},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, ErrorKind, Write},
};

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Split {
    phase: Phase,
    through_tick: u64,
    score: u32,
    materials: u32,
    report: Report,
    rule: Value,
}

impl Team {
    fn rule(&self) -> Value {
        match &self.program {
            Some(p) => {
                json!({"sourceHash":p.script.bundle["sourceHash"], "publishedAtTick":p.published})
            }
            None => json!({"preset":self.player.plan.preset}),
        }
    }

    pub fn close_phase(&mut self, phase: Phase, tick: u64) {
        self.splits.push(Split {
            phase,
            through_tick: tick,
            score: self.player.score,
            materials: self.player.materials,
            report: self.report.clone(),
            rule: self.rule(),
        });
    }

    fn card(&self, rank: usize, season: &Season, tick: u64) -> Value {
        let (breakdown, ledger) = self.score_report(season);
        json!({
            "playerId": self.player.id, "rank": rank, "score":self.player.score,
            "materials":self.player.materials, "report":self.report, "rule":self.rule(),
            "breakdown": breakdown, "scoreLedger": ledger,
            "scriptHealth": self.script_health,
            "objectives": self.objective_views(season, tick),
            "closedPhases":self.splits
        })
    }
}

#[derive(Serialize, Deserialize)]
pub struct Results {
    season: Value,
    standings: Value,
    cards: BTreeMap<String, Value>,
}

impl Results {
    fn validate(&self, id: &str) -> io::Result<()> {
        let players = self.season["players"].as_u64();
        let bots = self.season["bots"].as_u64().unwrap_or(0);
        if self.season["id"] != id
            || self.season["phase"] != "settled"
            || players.and_then(|n| n.checked_sub(bots)) != Some(self.cards.len() as u64)
            || self.standings.as_array().map(|s| s.len() as u64) != players
            || self.cards.values().any(|c| {
                !c["playerId"].is_string()
                    || !c["score"].is_u64()
                    || !c["rank"].is_u64()
                    || !c["breakdown"].is_object()
                    || !c["closedPhases"].is_array()
            })
        {
            return Err(io::Error::new(
                ErrorKind::InvalidData,
                "invalid season results",
            ));
        }
        Ok(())
    }

    pub fn personal(mut self, ticket: &str) -> Option<Value> {
        let mut card = self.cards.remove(ticket)?;
        card["season"] = self.season;
        card["standings"] = self.standings;
        Some(card)
    }
}

impl World {
    pub fn report_for(&self, player: &str) -> Value {
        let rows = self.standings();
        let rank = rows.iter().find(|r| r.id == player).unwrap().rank;
        let mut card = self.teams[player].card(rank, &self.season, self.tick);
        card["season"] = self.summary();
        card["standings"] = json!(rows);
        card
    }

    fn results(&self) -> Results {
        let rows = self.standings();
        let ranks: BTreeMap<_, _> = rows.iter().map(|r| (r.id, r.rank)).collect();
        let cards = self
            .tickets
            .iter()
            .map(|(ticket, owner)| {
                (
                    ticket.clone(),
                    self.teams[owner].card(ranks[owner.as_str()], &self.season, self.tick),
                )
            })
            .collect();
        Results {
            season: self.summary(),
            standings: json!(rows),
            cards,
        }
    }
}

impl Disk {
    pub fn sealed(&self, id: &str) -> bool {
        self.root.join(format!("{id}.results")).is_file()
    }

    pub fn seal(&self, world: &World) -> io::Result<()> {
        let id = &world.season.id;
        if world.phase() != Phase::Settled || self.sealed(id) {
            return Ok(());
        }
        self.write_results(id, &world.results())
    }

    fn write_results(&self, id: &str, results: &Results) -> io::Result<()> {
        let pending = self.root.join(format!("{id}.result-pending"));
        let mut file = File::create(&pending)?;
        file.write_all(&serde_json::to_vec(results)?)?;
        file.sync_all()?;
        fs::rename(pending, self.root.join(format!("{id}.results")))?;
        #[cfg(unix)]
        File::open(&self.root)?.sync_all()?;
        Ok(())
    }

    fn read_results(&self, id: &str) -> io::Result<Results> {
        let bytes = fs::read(self.root.join(format!("{id}.results")))?;
        let results: Results = serde_json::from_slice(&bytes)
            .map_err(|e| io::Error::new(ErrorKind::InvalidData, e))?;
        results.validate(id)?;
        Ok(results)
    }

    pub fn results(&self, id: &str) -> io::Result<Results> {
        // Do not scan historical worlds at startup. Only a damaged archive
        // takes the repair lock, on a blocking reader, never the turn writer.
        match self.read_results(id) {
            Err(e) if e.kind() == ErrorKind::InvalidData => {}
            result => return result,
        }
        let _repair = self
            .repair
            .lock()
            .map_err(|_| io::Error::other("archive repair"))?;
        match self.read_results(id) {
            Err(e) if e.kind() == ErrorKind::InvalidData => {}
            result => return result,
        }
        // A report read must never replay or truncate a journal. Only a
        // complete final checkpoint of this exact season is authoritative.
        let world = self.snapshot(id).map_err(io::Error::other)?.world;
        let season = &world.season;
        let final_tick = season
            .ends_at
            .checked_sub(season.opens_at)
            .and_then(|duration| duration.checked_div(season.tick_seconds));
        if world.tick == 0
            || final_tick != Some(world.tick)
            || world.tickets.len() > world.teams.len()
            || world
                .tickets
                .values()
                .any(|owner| !world.teams.contains_key(owner))
            || world.teams.iter().any(|(id, team)| team.player.id != *id)
        {
            return Err(io::Error::new(
                ErrorKind::InvalidData,
                "not a final checkpoint",
            ));
        }
        let results = world.results();
        results.validate(id)?;
        let backup = self
            .root
            .join(format!("{id}.results.corrupt-{}", uuid::Uuid::new_v4()));
        fs::hard_link(self.root.join(format!("{id}.results")), &backup)?;
        if let Err(e) = self.write_results(id, &results) {
            let _ = fs::remove_file(backup);
            return Err(e);
        }
        Ok(results)
    }
}

#[cfg(test)]
#[test]
fn settled_card_is_private_and_identical_after_rotation_and_restart() {
    use super::{disk::Game, schedule::Schedule};
    let dir = std::env::temp_dir().join(format!("archive-{}", uuid::Uuid::new_v4()));
    let disk = Disk::open(dir.clone()).unwrap();
    let mut world = World::new(Schedule::new("test", 4).unwrap().current(0), 0);
    world.join("private-one".into());
    world.join("private-two".into());
    disk.seal(&world).unwrap();
    assert!(!disk.sealed("test-0"));
    for _ in 0..600 {
        world.advance(Default::default());
    }
    let card = world.report_for("p1");
    let splits = card["closedPhases"].as_array().unwrap();
    assert_eq!(splits.len(), 3);
    assert_eq!(splits[2]["throughTick"], 600);
    assert_eq!(splits[2]["score"], card["score"]);
    assert_eq!(
        card["breakdown"]
            .as_object()
            .unwrap()
            .values()
            .map(|n| n.as_u64().unwrap())
            .sum::<u64>(),
        card["score"].as_u64().unwrap()
    );
    assert!(!card.to_string().contains("private-"));
    disk.save(&Game::from_world(world)).unwrap();
    drop(disk);
    let disk = Disk::open(dir.clone()).unwrap();
    assert_eq!(
        disk.results("test-0")
            .unwrap()
            .personal("private-one")
            .unwrap(),
        card
    );
    assert!(disk.results("test-0").unwrap().personal("other").is_none());
    drop(disk);
    fs::remove_dir_all(dir).unwrap();
}
