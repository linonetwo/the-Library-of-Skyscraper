use super::{
    economy::Tech,
    hall::walk::Landing,
    hex::Hex,
    pages::Operation,
    rules::Outcome,
    schedule::Phase,
    sight::{Index, Kind},
    world::{Actor, Preset, World},
};
use skyscraper_arena_server::{ScriptAction, ScriptIntent};
use std::collections::BTreeMap;

#[derive(Debug, Default, PartialEq, serde::Serialize)]
#[serde(tag = "type", content = "target", rename_all = "camelCase")]
pub enum Order {
    #[default]
    Wait,
    Move(Hex),
    Climb(Landing),
    Gather,
    Deliver,
    Attack(String),
    Cast(String),
    Channel,
    Claim,
    Build,
    Repair,
    LoadForStudy(Hex, Tech),
    Study(Hex, Tech),
    Page(Hex, Operation),
}

pub(super) fn selected<'a>(actor: &Actor, intents: &'a [ScriptIntent]) -> Option<&'a ScriptIntent> {
    selected_index(actor, intents).map(|i| &intents[i])
}

pub(super) fn selected_index(actor: &Actor, intents: &[ScriptIntent]) -> Option<usize> {
    intents
        .iter()
        .enumerate()
        .filter(|(_, i)| i.actor_id == actor.id)
        .max_by(|(_, a), (_, b)| a.priority.total_cmp(&b.priority))
        .map(|(i, _)| i)
}

fn script_order(
    actor: &Actor,
    intents: &[ScriptIntent],
    area: &std::collections::BTreeSet<Hex>,
) -> Order {
    let Some(choice) = selected(actor, intents) else {
        return Order::Wait;
    };
    let here = String::from(actor.room_id);
    match &choice.action {
        ScriptAction::Climb { edge_id } => Landing::from_edge(edge_id)
            .map(Order::Climb)
            .unwrap_or_default(),
        ScriptAction::Move { room_id } => Hex::try_from(room_id.clone())
            .ok()
            .filter(|pos| area.contains(pos))
            .map(Order::Move)
            .unwrap_or_default(),
        ScriptAction::Gather => Order::Gather,
        ScriptAction::ScanShelf { shelf_id } => Order::Page(
            Hex::try_from(shelf_id.clone()).unwrap(),
            Operation::ScanShelf,
        ),
        ScriptAction::IdentifyShelf { shelf_id } => Order::Page(
            Hex::try_from(shelf_id.clone()).unwrap(),
            Operation::IdentifyShelf,
        ),
        ScriptAction::Deliver => Order::Deliver,
        ScriptAction::Attack {
            target_id: Some(id),
        } => Order::Attack(id.clone()),
        ScriptAction::Cast { target_id, .. } => Order::Cast(target_id.clone()),
        ScriptAction::Claim { room_id } if *room_id == here => Order::Claim,
        ScriptAction::Build { room_id, kind } if *room_id == here && kind == "tower" => {
            Order::Build
        }
        ScriptAction::Repair { building_id } if *building_id == here => Order::Repair,
        _ => Order::Wait,
    }
}

impl World {
    /// Gatherers keep the supply route open even when the rest of the squad advances.
    fn supply(&self, actor: &Actor) -> Order {
        let player = &self.teams[&actor.owner].player;
        let here = actor.room_id;
        if actor.cargo > 0 && here == player.home {
            return Order::Deliver;
        }
        if actor.cargo >= actor.cargo_capacity
            || (actor.cargo > 0 && self.room(here).resources == 0)
        {
            return Order::Move(player.home);
        }
        let frontline = self.frontline_bots && actor.owner.starts_with("bot-");
        let destination = player
            .plan
            .target
            // A bot's front-line target is not a supply order for its haulers.
            .filter(|_| !frontline)
            .filter(|&h| {
                self.kind(h) == Kind::Resource && (h != here || self.room(h).resources > 0)
            })
            .or_else(|| {
                player
                    .home
                    .near(2)
                    .filter(|&p| self.room(p).resources > 0)
                    .min_by_key(|&p| {
                        let hostile =
                            frontline && self.room(p).owner.is_some_and(|o| o != actor.owner);
                        (hostile, p.distance(player.home), p.distance(here))
                    })
            });
        match destination {
            Some(p) if p == here => Order::Gather,
            Some(p) => Order::Move(p),
            None => Order::Move(player.home),
        }
    }

    fn preset(&self, actor: &Actor, index: &Index<'_>) -> Order {
        let player = &self.teams[&actor.owner].player;
        let here = actor.room_id;
        if actor.hp < 35 && here != player.home {
            return Order::Move(player.home);
        }
        if actor.hp < 75 && here == player.home {
            return Order::Wait;
        }
        if let Some(enemy) = index.weakest_enemy(here, &actor.owner, |a| self.clear_shot(actor, a))
        {
            return Order::Attack(enemy.id.clone());
        }
        if actor.role == "scout"
            && let Some(order) = self.research_trip(actor)
        {
            return order;
        }
        if actor.role == "gatherer"
            || (player.plan.preset == Preset::Gather && actor.role == "scout")
        {
            return self.supply(actor);
        }
        // A new assignment must not strand the previous job's cargo.
        if actor.cargo > 0 {
            return if here == player.home {
                Order::Deliver
            } else {
                Order::Move(player.home)
            };
        }
        let target = player
            .plan
            .target
            .unwrap_or_else(|| match player.plan.preset {
                Preset::Defend => player.home,
                Preset::Gather => player.home.step(Hex::default()),
                Preset::Expand => match self.phase() {
                    Phase::Opening => Hex(player.home.0, player.home.1 + 1),
                    Phase::Expansion => player.home.step(Hex::default()).step(Hex::default()),
                    _ => Hex::default(),
                },
            });
        if here != target {
            return Order::Move(target);
        }
        let room = self.room(here);
        if room.owner != Some(&actor.owner) {
            return Order::Claim;
        }
        match room.tower {
            0 if player.materials >= 20 => Order::Build,
            1..=99 if player.materials >= 2 => Order::Repair,
            _ => Order::Wait,
        }
    }

    pub fn orders(&self, scripts: &BTreeMap<String, Outcome>) -> BTreeMap<String, Order> {
        let index = Index::combat(self);
        let mut orders = BTreeMap::new();
        for (owner, team) in &self.teams {
            let script = scripts
                .get(owner)
                .map(|result| (result, self.visible(owner)));
            for id in &team.actors {
                let actor = &self.actors[id];
                if actor.hp == 0 {
                    continue;
                }
                if team.ink.locked(actor, self.tick + 1) {
                    orders.insert(id.clone(), Order::Channel);
                    continue;
                }
                let action = match &script {
                    Some((result, area)) => match (&result.study, &result.invoke) {
                        (Some(study), _) if study.actor_id == *id => {
                            Order::Study(study.room_id, study.tech)
                        }
                        (_, Some(call)) if call.actor_id == *id => Order::Page(
                            call.shelf_id,
                            Operation::InvokePage {
                                key: call.key.clone(),
                            },
                        ),
                        _ => script_order(actor, &result.intents, area),
                    },
                    None => self.preset(actor, &index),
                };
                let action = match action {
                    Order::Page(room, _)
                        if room == actor.room_id
                            && !actor.at_archive()
                            && self.local_archive(room).is_some() =>
                    {
                        Order::Climb(Landing::West)
                    }
                    Order::Page(..) => action,
                    Order::Climb(_) | Order::Wait | Order::Attack(_) | Order::Cast(_) => action,
                    _ if actor.hall_step.is_some() => Order::Climb(Landing::Ground),
                    _ => action,
                };
                orders.insert(id.clone(), action);
            }
        }
        orders
    }

    pub fn can_claim(&self, here: Hex) -> bool {
        match self.kind(here) {
            Kind::Base => false,
            Kind::Core => self.phase() == Phase::Conflict,
            _ => true,
        }
    }
}
