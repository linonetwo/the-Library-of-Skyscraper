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
    io::{self, Write},
};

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
        let pending = self.root.join(format!("{id}.result-pending"));
        let mut file = File::create(&pending)?;
        file.write_all(&serde_json::to_vec(&world.results())?)?;
        file.sync_all()?;
        fs::rename(pending, self.root.join(format!("{id}.results")))?;
        #[cfg(unix)]
        File::open(&self.root)?.sync_all()?;
        Ok(())
    }

    pub fn results(&self, id: &str) -> io::Result<Results> {
        Ok(serde_json::from_slice(&fs::read(
            self.root.join(format!("{id}.results")),
        )?)?)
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
