use super::*;
use crate::seasons::hall::impacts::Volley;
use skyscraper_arena_server::atrium::{ContactKind, Surface};

fn support_id(surface: Surface) -> String {
    match surface {
        Surface::Floor(n) => format!("floor:{n}"),
        Surface::Stair(n) => format!("stair:{n}"),
        Surface::Bridge => "bridge".into(),
    }
}

impl Flight {
    fn point(&self, step: u64) -> Point {
        let origin = muzzle(self.cast.origin);
        let n = step as i64;
        Point {
            x: origin.x + n * self.step.x,
            y: origin.y + n * self.step.y,
            z: origin.z + n * self.step.z,
        }
    }

    fn segment(&self, tick: u64) -> Segment {
        let i = tick - self.cast.release_tick();
        Segment {
            cast: self.cast.clone(),
            tick,
            seq: (i + 1) as u8,
            from: self.point(i - 1),
            to: self.point(i),
            target: None,
            damage: 0,
            surface: None,
            phase: if i == STEPS { "miss" } else { "flight" },
            reason: (i == STEPS).then_some("rangeEnd"),
        }
    }
}

impl World {
    fn trace_segment(&self, flight: &Flight, volley: &mut Volley) -> Option<Segment> {
        let mut segment = flight.segment(self.tick + 1);
        let room = flight.cast.room;
        let bodies: Vec<_> = self
            .guards()
            .filter(|g| g.room_id == room && g.hp > 0)
            .map(|g| (g.id.as_str(), g.hall_position()))
            .collect();
        let Some(hit) = self.first_contact(room, segment.from, segment.to, &bodies) else {
            return Some(segment);
        };
        segment.to = hit.point;
        segment.phase = "miss";
        segment.reason = match hit.kind {
            ContactKind::Solid | ContactKind::Cover => {
                segment.surface = hit.surface.map(support_id);
                Some("cover")
            }
            ContactKind::Outside => Some("outside"),
            ContactKind::Pve(id) => {
                let caster = &self.actors[&flight.cast.actor];
                let guard = self.combatant(id)?;
                segment.damage = volley.spell(caster, guard, DAMAGE);
                // Resolve the hit even after the team has lost sight of the guard.
                if !self.sight(&caster.owner).actors.iter().any(|a| a.id == id) {
                    return None;
                }
                if segment.damage > 0 {
                    segment.phase = "hit";
                    segment.target = Some(id.into());
                    None
                } else {
                    Some("targetGone")
                }
            }
        };
        Some(segment)
    }

    pub(in crate::seasons::spells) fn step_bolts(&mut self, volley: &mut Volley) {
        let Some(mut bolts) = self.bolts.take() else {
            return;
        };
        let tick = self.tick + 1;
        bolts.events.retain(|s| tick - s.tick < 4);
        bolts.active.sort_by(|a, b| {
            (a.cast.start, &a.cast.actor, a.cast.bolt).cmp(&(
                b.cast.start,
                &b.cast.actor,
                b.cast.bolt,
            ))
        });
        bolts.active.retain(|f| {
            let Some(segment) = self.trace_segment(f, volley) else {
                return false;
            };
            let active = segment.phase == "flight";
            bolts.events.push_back(segment);
            active
        });
        self.bolts = Some(bolts);
    }
}
