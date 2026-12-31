use crate::{Mode, ScenarioId, ScriptDecision, Session};
use serde_json::{Value, json};

fn decide(session: &mut Session, actor: &str, action: &str) {
    let mut intent = match action {
        "move" => json!({"roomId": "room-1"}),
        "gather" => json!({}),
        _ => json!({"shelfId":"room-1-shelf-2"}),
    };
    intent["type"] = json!(action);
    intent["actorId"] = json!(actor);
    intent["priority"] = json!(20);
    let decision: ScriptDecision = serde_json::from_value(json!({
        "playerId":"p1", "sourceHash":"rule-a", "intents":[intent],
    }))
    .unwrap();
    session.advance_scripted(vec![decision]);
}

fn view(session: &Session) -> Value {
    json!(session.shelf_view("p1").unwrap())
}

#[test]
fn decisions_replay_the_same_private_experiment_and_only_spend_carried_cost_once() {
    let mut session = Session::new_scenario(
        "shelf".into(),
        Mode::Training,
        42,
        ScenarioId::FirstExpedition,
    );
    session.join("secret".into()).unwrap();
    session.set_script_metadata(
        "p1",
        Some(crate::ScriptMetadata {
            source_hash: "rule-a".into(),
            entry: "main.ts".into(),
            published_at_tick: 0,
        }),
    );
    let actor = "p1-gatherer";
    let stock = session.players["p1"].materials;
    // No script may bypass ownership, reach, discovery, or the cost check.
    decide(&mut session, actor, "scanShelf");
    assert!(view(&session)["candidate"].is_null());
    decide(&mut session, actor, "move");
    for _ in 0..15 {
        session.advance_scripted(vec![]);
    }
    decide(&mut session, "p2-gatherer", "scanShelf");
    decide(&mut session, actor, "identifyShelf");
    assert!(view(&session)["candidate"].is_null());
    decide(&mut session, actor, "scanShelf");
    let scanned_at = session.recorded_operation_index().unwrap();
    let scanned = view(&session);
    assert_eq!(scanned["candidate"]["key"], "7·水 / β");
    assert!(scanned["remainingTicks"].is_null());
    decide(&mut session, actor, "identifyShelf");
    assert!(view(&session)["receipt"].is_null());
    decide(&mut session, actor, "gather");
    let before = session.owned_actor("p1", actor).unwrap().1.cargo;
    decide(&mut session, actor, "identifyShelf");
    let receipt = view(&session)["receipt"].clone();
    assert_eq!(receipt["cargoBefore"], before);
    assert_eq!(receipt["cargoAfter"], before - 3);
    decide(&mut session, actor, "identifyShelf");
    decide(&mut session, actor, "scanShelf");
    assert_eq!(
        session.owned_actor("p1", actor).unwrap().1.cargo,
        before - 3
    );
    assert_eq!(session.players["p1"].materials, stock);
    assert_eq!(view(&session)["receipt"], receipt);
    assert!(!json!(session.snapshot()).to_string().contains("water-1"));

    // Binding a new strategy does not reissue the discovery or reset its clock.
    let known = view(&session);
    session.set_script_metadata(
        "p1",
        Some(crate::ScriptMetadata {
            source_hash: "rule-b".into(),
            entry: "main.ts".into(),
            published_at_tick: session.tick,
        }),
    );
    assert_eq!(view(&session), known);
    let replay = session.export_replay().unwrap();
    assert_eq!(
        view(&replay.session_after_operation(scanned_at).unwrap()),
        scanned
    );
    let mut rebuilt = Session::from_replay(&replay).unwrap();
    assert_eq!(view(&rebuilt), view(&session));
    for _ in rebuilt.tick..121 {
        rebuilt.advance_scripted(vec![]);
    }
    assert_eq!(view(&rebuilt)["remainingTicks"], 0);
    assert_eq!(view(&rebuilt)["receipt"], receipt);
}
