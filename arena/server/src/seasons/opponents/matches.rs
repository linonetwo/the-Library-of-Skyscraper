//! Fixed opponents, identical starting resources and both spawn orders. Fast
//! forward the real short-season tick, not a second simulation or wall clock.
use super::*;
use crate::seasons::schedule::Schedule;

#[derive(Default, Debug)]
struct Totals {
    wins: u32,
    scores: [u32; 2],
    delivered: [u32; 2],
    dropped: [u32; 2],
    defeats: [u32; 2],
    control: [u32; 2],
    siege: u32,
    takeovers: u32,
    repairs: u32,
    studied: u32,
}

fn play(frontline: bool, opens: u64, first: bool, preset: Preset, totals: &mut Totals) {
    let season = Schedule::new("short", 16)
        .unwrap()
        .with_minimum(2)
        .current(opens);
    let mut w = World::new(season, opens);
    w.frontline_bots = frontline;
    for id in if first {
        ["bot-1", "p1"]
    } else {
        ["p1", "bot-1"]
    } {
        w.spawn_team(id.into());
    }
    w.teams.get_mut("bot-1").unwrap().player.plan.preset = Preset::Expand;
    w.teams.get_mut("p1").unwrap().player.plan.preset = preset;
    while w.phase() != Phase::Settled {
        let cargo: Vec<_> = w.actors.values().map(|a| a.cargo).collect();
        let old = w.sites.clone();
        w.advance(Default::default());
        for (a, before) in w.actors.values().zip(cargo) {
            if a.hp == 0 {
                totals.dropped[usize::from(a.owner == "p1")] += before;
            }
            if a.owner == "bot-1" {
                totals.siege += u32::from(a.state == "sieging");
                totals.repairs += u32::from(a.state == "repairing");
                totals.studied += u32::from(a.state == "studying");
            }
        }
        for (hex, site) in old {
            if site.owner.as_deref() == Some("p1")
                && w.sites[&hex].owner.as_deref() == Some("bot-1")
            {
                totals.takeovers += 1;
            }
        }
    }
    for (i, id) in ["bot-1", "p1"].iter().enumerate() {
        let t = &w.teams[*id];
        totals.scores[i] += t.player.score;
        totals.delivered[i] += t.report.delivered;
        totals.defeats[i] += t.report.defeats;
        totals.control[i] += t.report.control_score;
    }
    totals.wins += u32::from(w.teams["bot-1"].player.score > w.teams["p1"].player.score);
}

#[test]
#[ignore = "paired 5400-tick matches; run explicitly with --ignored --nocapture"]
fn paired_short_matches() {
    for frontline in [false, true] {
        for preset in [Preset::Gather, Preset::Expand] {
            let mut totals = Totals::default();
            for opens in [0, 3600, 7200] {
                for first in [true, false] {
                    play(frontline, opens, first, preset, &mut totals);
                }
            }
            println!("frontline={frontline} vs {preset:?} (bot, p1; 6 games) {totals:?}");
            assert!(totals.delivered.iter().all(|n| *n > 0));
            if frontline && preset == Preset::Expand {
                assert!(totals.siege > 0 && totals.takeovers > 0 && totals.studied > 0);
            }
        }
    }
}

#[test]
fn low_population_openings() {
    for seats in 1..=2 {
        for frontline in [false, true] {
            let mut w = World::new(Schedule::new("short", 16).unwrap().current(0), 0);
            w.frontline_bots = frontline;
            for i in 0..seats {
                w.join(i.to_string());
            }
            for _ in 0..120 {
                w.advance(Default::default());
            }
            assert_eq!((w.tickets.len(), w.teams.len()), (seats, 4));
            for t in w.teams.values() {
                println!(
                    "{seats} seats frontline={frontline} {} score={} {:?}",
                    t.player.id, t.player.score, t.report
                );
                assert!(t.report.delivered > 0);
            }
        }
    }
}
