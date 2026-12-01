use serde_json::{Value, json};
use skyscraper_arena_server::tower::{
    study::held_study,
    trial::{Operation, TrialSession, held_trial},
};

fn cmd(kind: &str, id: &str, slot: &str) -> Operation {
    serde_json::from_value(json!({
        "type":kind,"clientCommandId":id,"actorId":"walker","slotId":slot,
    }))
    .unwrap()
}
fn restored(session: &TrialSession) -> TrialSession {
    let saved = serde_json::to_vec(session).unwrap();
    let recovered: TrialSession = serde_json::from_slice(&saved).unwrap();
    recovered.validate(held_trial()).unwrap();
    recovered
}
fn pose(value: &Value) -> &Value {
    &value["actors"][0]["pose"]
}

fn walk(s: &mut TrialSession, op: Operation, expected_connectors: &[&str], floor: &str) {
    let g = held_trial();
    assert!(s.apply(op.clone(), g).unwrap());
    assert!(!s.apply(op, g).unwrap());
    assert!(s.is_moving());

    let mut connectors = Vec::new();
    let mut clone = None;
    let mut previous: Option<Value> = None;
    loop {
        let current = s.snapshot(g);
        let p = pose(&current);
        if let Some(clone) = clone.as_ref() {
            assert_eq!(current, TrialSession::snapshot(clone, g));
        }
        if p["kind"] == "standing" {
            assert_eq!(p["floorId"], floor);
            break;
        }
        if let Some(connector) = p["connectorId"].as_str() {
            if connectors.last().is_none_or(|v| v != connector) {
                connectors.push(connector.to_string());
            }
        }
        let endpoint_ids = [
            p["fromEndpoint"]["endpointId"].as_str(),
            p["toEndpoint"]["endpointId"].as_str(),
        ];
        if p["supportId"].as_str().unwrap().ends_with("/flight")
            && p["elapsedTicks"].as_u64().unwrap() > 0
        {
            assert!(matches!(
                endpoint_ids,
                [Some("W0"), Some("W1")]
                    | [Some("W1"), Some("W0")]
                    | [Some("E1"), Some("E2")]
                    | [Some("E2"), Some("E1")]
            ));
            assert!(p.get("floorId").is_none());
            if clone.is_none() {
                clone = Some(restored(s));
            }
        }
        if let Some(before) = &previous {
            for axis in ["x", "y", "z"] {
                let prev = before["point"][axis].as_i64().unwrap();
                let after = p["point"][axis].as_i64().unwrap();
                assert!((prev - after).abs() <= 1500, "discontinuous {axis}");
            }
        }
        previous = Some(p.clone());
        if let Some(clone) = &mut clone {
            assert!(clone.advance());
        }
        assert!(s.advance());
    }
    assert_eq!(connectors, expected_connectors);
    assert!(!s.advance());
}

#[test]
fn files_bookmark_and_returns_over_the_same_connectors() {
    let g = held_trial();
    assert_ne!(g.hash, held_study().geometry_hash);
    assert!(!g.connectors.iter().find(|x| x.kind == "lift").unwrap().open);
    assert!(!g.known_geometry.supports(
        "F1/ring",
        "F1/room",
        &skyscraper_arena_server::tower::asset::Point {
            x: 2000,
            y: 8000,
            z: 4000
        }
    ));
    let mut s = TrialSession::new("test".into(), "test-owner".into(), g);
    assert!(s.apply(cmd("interact", "early", "objective"), g).is_err());
    assert!(s.apply(cmd("moveTo", "lift", "lift-F2"), g).is_err());
    walk(
        &mut s,
        cmd("moveTo", "out-bridge", "bridge-center"),
        &["stairs-west", "bridge-west"],
        "F1",
    );
    assert_eq!(s.snapshot(g), restored(&s).snapshot(g));
    assert!(
        s.apply(cmd("interact", "fetch", "bridge-center"), g)
            .unwrap()
    );
    walk(
        &mut s,
        cmd("moveTo", "out-top", "objective"),
        &["bridge-east", "stairs-east"],
        "F2",
    );
    assert!(s.apply(cmd("interact", "file", "objective"), g).unwrap());
    assert!(!s.apply(cmd("interact", "file", "objective"), g).unwrap());
    assert!(
        s.apply(cmd("interact", "file-again", "objective"), g)
            .is_err()
    );
    walk(
        &mut s,
        cmd("moveTo", "back-bridge", "bridge-center"),
        &["stairs-east", "bridge-east"],
        "F1",
    );
    walk(
        &mut s,
        cmd("moveTo", "back-start", "spawn-west"),
        &["bridge-west", "stairs-west"],
        "F0",
    );
    let final_state = s.snapshot(g);
    assert_eq!(final_state["opIndex"], 6);
    assert_eq!(final_state["task"]["phase"], "filed");
    assert_eq!(pose(&final_state)["slotId"], "spawn-west");
}

#[test]
fn restart_requires_the_held_geometry() {
    let g = held_trial();
    let mut saved =
        serde_json::to_value(TrialSession::new("test".into(), "owner".into(), g)).unwrap();
    saved["geometryHash"] = json!("wrong");
    let recovered: TrialSession = serde_json::from_value(saved).unwrap();
    assert!(recovered.validate(g).is_err());
}
