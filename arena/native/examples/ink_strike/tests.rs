use super::*;
use serde_json::{Value, json};

fn frame(tick: u32, op: u32, phase: &str) -> Value {
    let mut actor = json!({"actorId":"A","weapon":"staff"});
    if phase == "charging" {
        actor["cast"] = json!({"skillId":"ink-strike","startedTick":10,"releaseTick":12,
            "endsTick":14,"targetId":"B"});
    }
    let mut events = vec![];
    if matches!(phase, "interrupted" | "released") {
        events.push(
            json!({"tick":tick,"tactical":{"action":"cast","actorId":"A","targetId":"B",
            "phase":phase,"values":{"hpBefore":80,"hpAfter":64},"targetPosition":{"x":8,"y":3}}}),
        );
    }
    json!({"operationIndex": op, "snapshot":{
        "simulationVersion":8, "tick":tick,"tickDurationMs":500,
        "rooms":[{"id":"room"}],"worldMap":{"rooms":[{"id":"room","floorHalfSize":3,"center":{"x":8,"y":2}}]},
        "actors":[{"id":"A","roomId":"room","worldPosition":{"x":7,"y":2},"hp":50}],
        "enemies":[{"id":"B","roomId":"room","worldPosition":{"x":9,"y":3},"hp":64}],
        "tactics":{"actorStates":[actor]},"events":events
    }})
}

fn track(end: Value) -> Track {
    let t: Timeline = serde_json::from_value(json!({"frames":[end, frame(10,2,"charging"),
        frame(10,1,"idle"),frame(13,5,"idle")]}))
    .unwrap();
    t.first_cast().unwrap()
}

#[test]
fn later_operation_is_selected_and_seek_does_not_replay_an_earlier_impact() {
    let tape = track(frame(12, 4, "released"));
    let sample = || tape.sample(12.25).unwrap();
    assert_eq!(sample().phase, Phase::Strike(Point { x: 0., y: 1. }, 0.25));
    assert_ne!(sample().target, Point { x: 0., y: 1. });
    assert_eq!(tape.sample(13.).unwrap().phase, Phase::Idle);
    assert!(tape.sample(11.).is_none());
    assert_eq!(tape.sample(10.5).unwrap().phase, Phase::Charge(0.25));
    assert_eq!(sample().phase, Phase::Strike(Point { x: 0., y: 1. }, 0.25));
}

#[test]
fn interruption_replaces_charge_and_cannot_stamp_even_if_target_position_is_present() {
    let mut end = frame(11, 3, "interrupted");
    end["snapshot"]["tactics"] = frame(11, 3, "charging")["snapshot"]["tactics"].take();
    let tape = track(end);
    assert_eq!(tape.sample(11.25).unwrap().phase, Phase::Break(0.5));
    assert_eq!(tape.sample(11.5).unwrap().phase, Phase::Recover);
}

#[test]
fn removed_target_room_or_event_proof_cannot_make_a_hit() {
    let mut end = frame(12, 4, "released");
    end["snapshot"]["events"][0]["tactical"]["values"]["hpAfter"] = json!(80);
    assert_eq!(track(end.clone()).sample(12.).unwrap().phase, Phase::Idle);
    for key in ["enemies", "actors", "rooms"] {
        let mut hidden = frame(12, 4, "released");
        hidden["snapshot"][key] = json!([]);
        assert!(track(hidden).sample(12.).is_none());
    }
    end["snapshot"]["events"][0]["tactical"]["values"]["hpAfter"] = json!(64);
    end["snapshot"]["events"][0]["tactical"]["targetPosition"] = json!({"x":12,"y":2});
    assert_eq!(track(end).sample(12.).unwrap().phase, Phase::Idle);
}
