use super::{Hex, Plan};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{Arc, Mutex},
};

/// One immutable recipe per world. Bound memory by active halls, not by the
/// number of rooms ever explored. Contacts and occupants stay out of the cache.
const SLOTS: usize = 128;

#[derive(Default, Debug)]
struct Plans {
    rooms: BTreeMap<Hex, Arc<Plan>>,
    order: VecDeque<Hex>,
}

#[derive(Default, Debug)]
pub(in crate::seasons) struct Cache(Mutex<Plans>);

impl Cache {
    pub(super) fn get(&self, id: Hex, build: impl FnOnce() -> Plan) -> Arc<Plan> {
        let mut plans = self.0.lock().unwrap();
        if let Some(room) = plans.rooms.get(&id) {
            return room.clone();
        }
        if plans.rooms.len() == SLOTS {
            let oldest = plans.order.pop_front().unwrap();
            plans.rooms.remove(&oldest);
        }
        let room = Arc::new(build());
        plans.order.push_back(id);
        plans.rooms.insert(id, room.clone());
        room
    }
}

#[test]
fn live_actors_and_frozen_floorplans_have_separate_lifetimes() {
    use crate::seasons::{schedule::Schedule, world::World};
    let mut world = World::new(Schedule::new("test", 8).unwrap().current(0), 0);
    let owner = world.join("test".into());
    let room = world.teams[&owner].player.home;
    let original = world.hall_plan(room);
    let before = world.hall(room, &owner);
    world.actors.get_mut("p1-scout").unwrap().hp = 0;
    let after = world.hall(room, &owner);
    assert!(Arc::ptr_eq(&original, &world.hall_plan(room)));
    assert_ne!(before["actors"], after["actors"]);
    for i in 0..SLOTS {
        world.hall_plan(Hex(i as i32, 99));
    }
    assert_eq!(world.halls.0.lock().unwrap().rooms.len(), SLOTS);
    assert!(!Arc::ptr_eq(&original, &world.hall_plan(room)));
    assert_eq!(world.hall(room, &owner), after);
}
