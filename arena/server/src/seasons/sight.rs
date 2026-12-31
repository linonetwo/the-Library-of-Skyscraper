use super::{
    hex::Hex,
    world::{Actor, World},
};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Base,
    Resource,
    Shelf,
    Hall,
    Core,
}

#[derive(Debug, Serialize)]
pub struct Room<'a> {
    pub id: Hex,
    q: i32,
    r: i32,
    pub kind: Kind,
    pub resources: u32,
    pub owner: Option<&'a str>,
    pub tower: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) pve: Option<super::pve::Warning>,
}

pub struct Sight<'a> {
    pub tick: u64,
    pub(super) mobile_guards: bool,
    pub rooms: Vec<Room<'a>>,
    pub actors: Vec<&'a Actor>,
}

impl World {
    pub fn kind(&self, Hex(q, r): Hex) -> Kind {
        let tile = (q.rem_euclid(4), r.rem_euclid(4));
        match tile {
            (0, 0) if q == 0 && r == 0 => Kind::Core,
            (0, 0) => Kind::Base,
            (1, 0) | (3, 0) => Kind::Resource,
            (0, 1) => Kind::Shelf,
            _ => {
                let n = ((i64::from(q) * 73856093)
                    ^ (i64::from(r) * 19349663)
                    ^ self.season.opens_at as i64)
                    .rem_euclid(17);
                match n {
                    0..=2 => Kind::Resource,
                    3..=4 => Kind::Shelf,
                    _ => Kind::Hall,
                }
            }
        }
    }

    pub fn room(&self, id: Hex) -> Room<'_> {
        let kind = self.kind(id);
        let site = self.sites.get(&id);
        let spent = site.map_or(0, |s| {
            s.depleted
                .saturating_sub(((self.tick - s.harvested_at) / 4) as u32)
        });
        Room {
            id,
            q: id.0,
            r: id.1,
            kind,
            owner: site.and_then(|s| s.owner.as_deref()),
            resources: if kind == Kind::Resource {
                40 - spent
            } else {
                0
            },
            tower: site.map_or(0, |s| s.tower),
            pve: self.resource_pve.as_ref().and_then(|p| p.warning(id, kind)),
        }
    }

    pub fn visible(&self, owner: &str) -> BTreeSet<Hex> {
        let team = &self.teams[owner];
        let mut area: BTreeSet<_> = team.player.home.near(2).collect();
        for id in &team.actors {
            let actor = &self.actors[id];
            if actor.hp > 0 {
                area.extend(actor.room_id.near(2));
            }
        }
        area
    }

    pub fn sight(&self, owner: &str) -> Sight<'_> {
        let area = self.visible(owner);
        let spotted = self.spotter(owner);
        let actors = self
            .combatants()
            .filter(|a| a.owner == owner || (a.hp > 0 && area.contains(&a.room_id) && spotted(a)))
            .collect();
        Sight {
            tick: self.tick,
            mobile_guards: self.pve_mobile(),
            rooms: area.into_iter().map(|pos| self.room(pos)).collect(),
            actors,
        }
    }
}

/// One spatial index per simulation turn. Actors far from a team need no script serialization.
pub struct Index<'a>(BTreeMap<Hex, Vec<&'a Actor>>);
impl<'a> Index<'a> {
    pub fn combat(world: &'a World) -> Self {
        let mut index = Self::new(world);
        for guard in world.guards() {
            index.0.entry(guard.room_id).or_default().push(guard);
        }
        index
    }

    pub fn new(world: &'a World) -> Self {
        let mut cells = BTreeMap::<_, Vec<_>>::new();
        for actor in world.actors.values().filter(|a| a.hp > 0) {
            cells.entry(actor.room_id).or_default().push(actor);
        }
        Self(cells)
    }

    pub fn at(&self, id: Hex) -> &[&'a Actor] {
        self.0.get(&id).map_or(&[], Vec::as_slice)
    }

    // Keep the first tie in actor-ID order. Once a hittable candidate exists,
    // equal or healthier targets cannot win and need no geometric trace.
    pub fn weakest_enemy(
        &self,
        id: Hex,
        owner: &str,
        hittable: impl Fn(&Actor) -> bool,
    ) -> Option<&'a Actor> {
        let mut best: Option<&Actor> = None;
        for &actor in self.at(id) {
            if actor.owner != owner && best.is_none_or(|b| actor.hp < b.hp) && hittable(actor) {
                best = Some(actor);
            }
        }
        best
    }
}
