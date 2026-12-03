// These assertions preserve the historical v0.2 timing/economy for old recordings.
use super::*;

fn session() -> Session {
    let mut session = Session::new_legacy("wardrobe".into(), Mode::Online, 42);
    session.join("first".into()).unwrap();
    session.join("second".into()).unwrap();
    session
}

fn outfit() -> Appearance {
    Appearance {
        outfit: Outfit::Warden,
        hair: Hair::Midnight,
        weapon: false,
        top: None,
        mantle: None,
    }
}

fn equip(actor_id: &str) -> Command {
    Command::Equip {
        actor_id: actor_id.into(),
        appearance: outfit(),
    }
}

fn actor(session: &mut Session, id: &str) -> Actor {
    session
        .snapshot()
        .actors
        .into_iter()
        .find(|actor| actor.id == id)
        .unwrap()
}

#[test]
fn appearance_defaults_and_two_player_ownership() {
    let mut session = session();
    assert_eq!(
        actor(&mut session, "p1-guard").appearance,
        Appearance::for_role("guard")
    );
    session.command("p1", equip("p1-scout")).unwrap();
    assert_eq!(actor(&mut session, "p1-scout").appearance, outfit());
    assert_eq!(
        actor(&mut session, "p2-scout").appearance,
        Appearance::for_role("scout")
    );
    assert!(session.command("p2", equip("p1-gatherer")).is_err());
    session.command("p2", equip("p2-gatherer")).unwrap();
    assert_eq!(actor(&mut session, "p2-gatherer").appearance, outfit());
}

#[test]
fn equipment_has_its_own_lane_alongside_tactical_actions() {
    let mut session = session();
    session.command("p1", equip("p1-scout")).unwrap();
    session
        .command(
            "p1",
            Command::Move {
                actor_id: "p1-scout".into(),
                room_id: "room-1".into(),
            },
        )
        .unwrap();
    session.command("p1", equip("p1-scout")).unwrap();
    assert_eq!(session.tick, 0);
    assert_eq!(session.manual_actions["p1-scout"], 0);
    let mut query = session.world.query::<&mut Actor>();
    query
        .iter_mut(&mut session.world)
        .find(|actor| actor.id == "p1-scout")
        .unwrap()
        .hp = 0;
    session.command("p1", equip("p1-scout")).unwrap();
    assert_eq!(actor(&mut session, "p1-scout").appearance, outfit());
}

#[test]
fn appearance_protocol_and_replay_preserve_full_outfit() {
    let mut session = session();
    let command = serde_json::json!({
        "type": "equip",
        "actorId": "p1-scout",
        "appearance": {"outfit": "warden", "hair": "midnight", "weapon": false}
    });
    session
        .command("p1", serde_json::from_value(command.clone()).unwrap())
        .unwrap();
    assert_eq!(serde_json::to_value(equip("p1-scout")).unwrap(), command);
    session.advance();
    let replay = session.export_replay().unwrap();
    let mut restored = Session::from_replay(&replay).unwrap();
    assert_eq!(actor(&mut restored, "p1-scout").appearance, outfit());
    assert_eq!(
        serde_json::to_value(session.snapshot()).unwrap(),
        serde_json::to_value(restored.snapshot()).unwrap()
    );
    assert_eq!(
        serde_json::to_value(&replay.timeline().unwrap().frames.last().unwrap().snapshot).unwrap(),
        serde_json::to_value(restored.snapshot()).unwrap()
    );
}

#[test]
fn optional_slots_preserve_legacy_json_and_false() {
    let old = serde_json::json!({"outfit":"warden","hair":"midnight","weapon":false});
    let parsed: Appearance = serde_json::from_value(old.clone()).unwrap();
    assert_eq!(parsed.top, None);
    assert_eq!(parsed.mantle, None);
    assert_eq!(serde_json::to_value(parsed).unwrap(), old);
    let changed = Appearance {
        top: Some(Top::Field),
        mantle: Some(false),
        ..parsed
    };
    let json = serde_json::to_value(changed).unwrap();
    assert_eq!(json["mantle"], false);
    assert_eq!(json["top"], "field");
    assert_eq!(serde_json::from_value::<Appearance>(json).unwrap(), changed);
}
#[test]
fn optional_slots_owner_replay_and_checkpoint() {
    let mut session = session();
    for (top, mantle) in [(Top::Ink, true), (Top::Field, false)] {
        let appearance = Appearance {
            top: Some(top),
            mantle: Some(mantle),
            ..outfit()
        };
        let command = Command::Equip {
            actor_id: "p2-scout".into(),
            appearance,
        };
        assert!(session.command("p1", command.clone()).is_err());
        session.command("p2", command).unwrap();
        assert_eq!(actor(&mut session, "p2-scout").appearance, appearance);
        assert_eq!(
            actor(&mut session, "p1-scout").appearance,
            Appearance::for_role("scout")
        );
        let replay = session.export_replay().unwrap();
        let mut restored = Session::from_replay(&replay).unwrap();
        assert_eq!(actor(&mut restored, "p2-scout").appearance, appearance);
        assert_eq!(
            replay
                .timeline()
                .unwrap()
                .frames
                .last()
                .unwrap()
                .snapshot
                .actors
                .iter()
                .find(|a| a.id == "p2-scout")
                .unwrap()
                .appearance,
            appearance
        );
        let checkpoint = serde_json::to_vec(&session.checkpoint()).unwrap();
        let mut restored =
            Session::from_checkpoint(serde_json::from_slice(&checkpoint).unwrap()).unwrap();
        assert_eq!(actor(&mut restored, "p2-scout").appearance, appearance);
        assert_eq!(restored.tokens, session.tokens);
    }
}
