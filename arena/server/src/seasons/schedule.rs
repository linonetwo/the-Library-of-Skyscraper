use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Opening,
    Expansion,
    Conflict,
    Settled,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Control {
    #[default]
    Ownership,
    Guarded,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Season {
    pub id: String,
    pub opens_at: u64,
    pub ends_at: u64,
    pub tick_seconds: u64,
    pub capacity: usize,
    #[serde(default)]
    pub control: Control,
    #[serde(default)]
    pub minimum_teams: usize,
    // Missing in already-running seasons. Never retrofit new scoring rules.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) objective_rules: Option<super::objectives::Rules>,
}

#[derive(Clone, Copy)]
pub struct Schedule {
    pub name: &'static str,
    shard: u16,
    pub interval: u64,
    duration: u64,
    tick_seconds: u64,
    capacity: usize,
    minimum_teams: usize,
}

impl Schedule {
    pub fn on_shard(mut self, shard: u16) -> Self {
        self.shard = shard;
        self
    }

    pub fn namespace(self) -> String {
        if self.shard == 0 {
            self.name.into()
        } else {
            format!("{}-{}", self.name, self.shard)
        }
    }

    pub fn opened(self, id: &str) -> Option<u64> {
        let (profile, timestamp) = id.rsplit_once('-')?;
        (profile == self.namespace())
            .then(|| timestamp.parse().ok())
            .flatten()
    }

    pub fn past_retention(self, id: &str, time: u64) -> bool {
        self.opened(id)
            .is_some_and(|at| time.saturating_sub(at) >= self.duration + self.interval)
    }

    pub fn new(name: &str, capacity: usize) -> Result<Self, &'static str> {
        let (name, interval, duration, tick_seconds) = match name {
            "official" => ("official", 8 * 3600, 72 * 3600, 5),
            "short" => ("short", 3600, 3 * 3600, 2),
            "test" => ("test", 120, 600, 1),
            _ => return Err("ARENA_SEASON_PROFILE: official | short | test"),
        };
        Ok(Self {
            name,
            shard: 0,
            interval,
            duration,
            tick_seconds,
            capacity,
            minimum_teams: if name == "short" {
                4.min(capacity.saturating_sub(1))
            } else {
                0
            },
        })
    }

    pub fn current(self, now: u64) -> Season {
        let opens_at = now - now % self.interval;
        Season {
            id: format!("{}-{opens_at}", self.namespace()),
            opens_at,
            ends_at: opens_at + self.duration,
            tick_seconds: self.tick_seconds,
            capacity: self.capacity,
            control: Control::Guarded,
            minimum_teams: self.minimum_teams,
            objective_rules: Some(*super::objectives::DEFAULTS),
        }
    }

    pub fn with_minimum(mut self, count: usize) -> Self {
        self.minimum_teams = count.min(self.capacity);
        self
    }
}

impl Season {
    pub fn locks_at(&self) -> u64 {
        let window = if self.id.starts_with("official-") {
            8 * 3600
        } else {
            (self.ends_at - self.opens_at) * 2 / 3
        };
        self.opens_at + window
    }

    pub fn tick_at(&self, now: u64) -> u64 {
        now.min(self.ends_at).saturating_sub(self.opens_at) / self.tick_seconds
    }

    pub fn phase(&self, tick: u64) -> Phase {
        match tick * 3 / self.tick_at(self.ends_at) {
            0 => Phase::Opening,
            1 => Phase::Expansion,
            2 => Phase::Conflict,
            _ => Phase::Settled,
        }
    }
}

#[cfg(test)]
#[test]
fn official_waves_overlap_and_stop_at_72h() {
    use Phase::*;
    let calendar = Schedule::new("official", 256).unwrap();
    let first = calendar.current(0);
    assert_eq!(calendar.current(8 * 3600).opens_at, 8 * 3600);
    for (hour, expected) in [
        (0, Opening),
        (24, Expansion),
        (48, Conflict),
        (72, Settled),
        (80, Settled),
    ] {
        assert_eq!(first.phase(first.tick_at(hour * 3600)), expected);
    }
    assert_eq!(first.tick_at(80 * 3600), 51_840);
}
