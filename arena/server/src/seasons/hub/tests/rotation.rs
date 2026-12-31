//! Rotate submitted TS projects and built-in plans through the same starts.
use super::*;
use crate::seasons::{turn::Change, world::Plan};
use serde::Deserialize;
use serde_json::json;
use skyscraper_arena_server::{PublishedScript, SourceProject};

#[derive(Deserialize)]
struct Entry {
    name: String,
    #[serde(flatten)]
    rule: Input,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Input {
    Plan(Plan),
    Project(SourceProject),
}

enum Rule {
    Plan(Plan),
    Script(Box<PublishedScript>),
}

async fn roster() -> Vec<(String, Rule)> {
    let out = tokio::process::Command::new("node")
        .arg("../tools/season-rotation.mjs")
        .stderr(std::process::Stdio::inherit())
        .output()
        .await
        .unwrap();
    assert!(out.status.success());
    let entries: Vec<Entry> = serde_json::from_slice(&out.stdout).unwrap();
    let mut rules = vec![];
    for Entry { name, rule } in entries {
        let action = match rule {
            Input::Plan(plan) => Rule::Plan(plan),
            Input::Project(project) => {
                let compilation = crate::script_toolchain::compile_project(&project)
                    .await
                    .unwrap();
                let bundle = compilation["bundle"].clone();
                assert!(bundle.is_object(), "{name}: {}", compilation["diagnostics"]);
                println!(
                    "version {}",
                    json!({"name":name,"hash":bundle["sourceHash"],"files":project.files.len()})
                );
                Rule::Script(Box::new(PublishedScript { project, bundle }))
            }
        };
        rules.push((name, action));
    }
    rules
}

fn order(n: usize, offset: usize, reverse: bool) -> Vec<usize> {
    (0..n)
        .map(|slot| (offset + if reverse { n - slot } else { slot }) % n)
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "opt-in V8 matches: two complete rotations, 600 ticks each"]
async fn season_rotation() {
    if std::env::var_os("ARENA_ROTATE").is_none() {
        return;
    }
    let roster = roster().await;
    let n = roster.len();
    let schedule = Schedule::new("test", n).unwrap();
    let workers = ScriptWorkers::for_seasons();
    let mut errors = 0;
    for round in 0..2 * n {
        let mut world = World::new(schedule.current(0), 0);
        let mut players = vec![];
        for index in order(n, round % n, round >= n) {
            let (name, rule) = &roster[index];
            let id = world.join(name.clone());
            world.apply(match rule {
                Rule::Plan(p) => Change::Strategy(id.clone(), *p),
                Rule::Script(s) => Change::Publish(id.clone(), s.clone()),
            });
            players.push((id, name, 0));
        }
        while world.phase() != Phase::Settled {
            let decisions = rules::run(&world, &workers).await;
            world.advance(decisions);
            for (id, _, count) in &mut players {
                if world.teams[&*id]
                    .program
                    .as_ref()
                    .is_some_and(|p| p.last_error.is_some())
                {
                    *count += 1;
                }
            }
        }
        for (id, name, count) in players {
            errors += count;
            let report = world.report_for(&id);
            println!(
                "round {}",
                json!({"round":round,"slot":id,"name":name,
                "errors":count,"rank":report["rank"],"score":report["score"],
                "breakdown":report["breakdown"],"phases":report["closedPhases"]})
            );
        }
    }
    assert_eq!(errors, 0);
}

#[test]
fn every_rule_plays_every_start_in_both_directions() {
    for n in [6, 7, 8] {
        for reverse in [false, true] {
            for seat in 0..n {
                let mut found: Vec<_> = (0..n)
                    .map(|offset| order(n, offset, reverse)[seat])
                    .collect();
                found.sort();
                assert_eq!(found, (0..n).collect::<Vec<_>>());
            }
        }
    }
}
