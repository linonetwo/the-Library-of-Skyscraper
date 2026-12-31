use super::{schedule::Phase, world::World};
use serde::Serialize;
use std::{fmt::Write, time::Duration};

#[derive(Clone, Copy, Debug, Default)]
pub struct Operations {
    turns: u64,
    scripts: u64,
    failures: u64,
    slow: u32,
    turn_ms: u64,
    script_ms: u64,
    save_ms: u64,
    save_errors: u64,
    pub unsaved: bool,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Admission {
    Open,
    Paused,
    Full,
    Locked,
    Recovering,
    Busy,
    Settled,
}

impl Admission {
    pub fn reason(self) -> Option<&'static str> {
        match self {
            Self::Open => None,
            Self::Paused => Some("本分片暂停招收新队，原席位可重连"),
            Self::Full => Some("本场已满，请选择新场次"),
            Self::Locked => Some("报名已结束，原席位可重连"),
            Self::Recovering => Some("服务器正在恢复赛局"),
            Self::Busy => Some("当前负载较高，暂缓新队入场"),
            Self::Settled => Some("本场已结算"),
        }
    }
}

impl Operations {
    #[cfg(test)]
    pub(super) fn script_millis(&self) -> u64 {
        self.script_ms
    }

    pub fn turn(
        &mut self,
        world: &World,
        elapsed: Duration,
        scripts: Duration,
        count: usize,
        failed: usize,
    ) {
        self.turns += 1;
        self.scripts += count as u64;
        self.failures += failed as u64;
        self.turn_ms = elapsed.as_millis() as u64;
        self.script_ms = scripts.as_millis() as u64;
        self.slow = if self.turn_ms >= world.season.tick_seconds * 900 {
            self.slow + 1
        } else {
            0
        };
    }

    pub fn saved(&mut self, elapsed: Duration, ok: bool) {
        self.unsaved = !ok;
        self.save_ms = elapsed.as_millis() as u64;
        self.save_errors += u64::from(!ok);
    }

    pub fn admission(&self, world: &World, now: u64, paused: bool) -> Admission {
        let season = &world.season;
        if world.phase() == Phase::Settled {
            return Admission::Settled;
        }
        if self.unsaved || season.tick_at(now) > world.tick + 1 {
            return Admission::Recovering;
        }
        if now >= season.locks_at() {
            return Admission::Locked;
        }
        if world.teams.len() >= season.capacity {
            return Admission::Full;
        }
        if self.slow >= 3 {
            return Admission::Busy;
        }
        if paused {
            return Admission::Paused;
        }
        Admission::Open
    }

    pub fn metrics(&self, world: &World, now: u64, paused: bool, out: &mut String) {
        let season = &world.season;
        let lag = season.tick_at(now).saturating_sub(world.tick);
        for (name, value) in [
            ("teams", world.teams.len() as u64),
            ("actors", world.actors.len() as u64),
            ("tick", world.tick),
            ("behind_ticks", lag),
            ("turns_total", self.turns),
            ("script_calls_total", self.scripts),
            ("script_errors_total", self.failures),
            ("turn_milliseconds", self.turn_ms),
            ("script_milliseconds", self.script_ms),
            ("checkpoint_milliseconds", self.save_ms),
            ("checkpoint_errors_total", self.save_errors),
            ("ready", u64::from(!self.unsaved && lag <= 1)),
            (
                "admitting",
                u64::from(self.admission(world, now, paused) == Admission::Open),
            ),
        ] {
            writeln!(
                out,
                "arena_season_{name}{{season=\"{}\"}} {value}",
                season.id
            )
            .unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seasons::schedule::Schedule;

    #[test]
    fn late_join_window_closes_but_existing_seat_remains() {
        let season = Schedule::new("official", 2).unwrap().current(0);
        let mut world = World::new(season, 8 * 3600);
        let owner = world.join("ticket".into());
        let ops = Operations::default();
        assert_eq!(ops.admission(&world, 8 * 3600, true), Admission::Locked);
        assert_eq!(world.state(&owner)["player"]["id"], owner);
        assert_eq!(world.phase(), Phase::Opening);
    }

    #[test]
    fn recovering_and_sustained_pressure_gate_new_players() {
        let world = World::new(Schedule::new("short", 2).unwrap().current(0), 0);
        let mut ops = Operations::default();
        let d = Duration::from_secs(2);
        assert_eq!(ops.admission(&world, 4, true), Admission::Recovering);
        ops.saved(d, false);
        assert_eq!(ops.admission(&world, 0, true), Admission::Recovering);
        ops.saved(Duration::ZERO, true);
        for _ in 0..3 {
            ops.turn(&world, d, d, 3, 1)
        }
        assert_eq!(ops.admission(&world, 0, true), Admission::Busy);
        ops.turn(&world, Duration::ZERO, Duration::ZERO, 3, 0);
        assert_eq!(ops.admission(&world, 0, false), Admission::Open);
        assert_eq!(ops.admission(&world, 0, true), Admission::Paused);
        let mut metrics = String::new();
        ops.metrics(&world, 0, true, &mut metrics);
        assert!(metrics.contains("arena_season_admitting{season=\"short-0\"} 0\n"));
        assert!(metrics.contains("arena_season_ready{season=\"short-0\"} 1\n"));
        assert!(metrics.contains("arena_season_script_calls_total{season=\"short-0\"} 12\n"));
        assert!(metrics.contains("arena_season_checkpoint_errors_total{season=\"short-0\"} 1\n"));
    }
}
