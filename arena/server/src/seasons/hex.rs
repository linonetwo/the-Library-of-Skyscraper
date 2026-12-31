use serde::{Deserialize, Serialize};

/// Strategic room coordinates. Geometry inside a room belongs to the tactical map.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct Hex(pub i32, pub i32);

impl From<Hex> for String {
    fn from(Hex(q, r): Hex) -> Self {
        format!("pcg:{q}:{r}")
    }
}

impl TryFrom<String> for Hex {
    type Error = &'static str;
    fn try_from(id: String) -> Result<Self, Self::Error> {
        let (q, r) = id
            .strip_prefix("pcg:")
            .and_then(|s| s.split_once(':'))
            .ok_or("room id")?;
        let read = |s: &str| {
            s.parse::<i32>()
                .ok()
                .filter(|n| (-100_000..=100_000).contains(n))
                .ok_or("room coordinate")
        };
        Ok(Self(read(q)?, read(r)?))
    }
}

impl Hex {
    pub fn distance(self, other: Self) -> i32 {
        let (q, r) = (self.0 - other.0, self.1 - other.1);
        q.abs().max(r.abs()).max((q + r).abs())
    }

    pub fn near(self, radius: i32) -> impl Iterator<Item = Self> {
        (-radius..=radius).flat_map(move |q| {
            let rows = (-radius).max(-q - radius)..=radius.min(-q + radius);
            rows.map(move |r| Self(self.0 + q, self.1 + r))
        })
    }

    pub fn step(self, to: Self) -> Self {
        self.near(1).min_by_key(|h| h.distance(to)).unwrap()
    }

    /// Reserve centres on a four-hex lattice in concentric rings, leaving the core neutral.
    pub fn spawn(index: usize) -> Self {
        let mut i = index as i32;
        let mut ring = 1;
        while i >= 6 * ring {
            i -= 6 * ring;
            ring += 1;
        }
        let mut p = Self(ring, 0);
        for (q, r) in [(0, -1), (-1, 0), (-1, 1), (0, 1), (1, 0), (1, -1)] {
            let n = ring.min(i);
            p.0 += q * n;
            p.1 += r * n;
            i -= n;
        }
        Self(4 * p.0, 4 * p.1)
    }
}
