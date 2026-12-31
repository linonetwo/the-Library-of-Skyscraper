use super::*;
use crate::seasons::turn::Change;

fn commit(w: &mut World, error: Option<&str>) {
    w.advance(BTreeMap::from([(
        "p1".to_owned(),
        error.map(Outcome::failed).unwrap_or_default(),
    )]));
}

#[test]
fn incidents_survive_restart_and_replay_expiry_but_only_in_the_owners_card() {
    let mut w = world();
    publish(&mut w, json!({"sourceHash":"alpha"}));
    w.join("second".into());
    commit(&mut w, Some("private error"));
    let mut saved = serde_json::to_value(&w).unwrap();
    saved["teams"]["p2"]
        .as_object_mut()
        .unwrap()
        .remove("script_health");
    let mut w: World = serde_json::from_value(saved).unwrap();
    commit(&mut w, Some("private error"));
    for _ in 0..80 {
        commit(&mut w, None);
    }
    let expected = json!({
        "firstTick":1, "decisions":82, "failures":2,
        "incidents":[{"sourceHash":"alpha","publishedAtTick":0,"firstTick":1,"lastTick":2,
            "failures":2, "message":"private error", "recoveredAtTick":3}]
    });
    assert_eq!(w.report_for("p1")["scriptHealth"], expected);
    assert!(!w.report_for("p2").to_string().contains("private error"));
    assert_eq!(w.report_for("p2")["scriptHealth"]["firstTick"], Value::Null);
    w.apply(Change::Strategy("p1".into(), Default::default()));
    w.tick = 599;
    w.advance(Default::default());
    assert_eq!(w.report_for("p1")["scriptHealth"], expected);
}

#[test]
fn switching_versions_does_not_claim_recovery_and_trimming_keeps_totals() {
    let mut w = world();
    publish(&mut w, json!({"sourceHash":"alpha"}));
    for n in 0..9 {
        commit(&mut w, Some(&format!("fault {n}")));
    }
    let mut script = w.teams["p1"].program.as_ref().unwrap().script.clone();
    script.bundle["sourceHash"] = json!("beta");
    w.apply(Change::Publish("p1".into(), Box::new(script)));
    commit(&mut w, None);
    let card = w.report_for("p1");
    let health = &card["scriptHealth"];
    assert_eq!(health["decisions"], 10);
    assert_eq!(health["failures"], 9);
    let incidents = health["incidents"].as_array().unwrap();
    assert_eq!(incidents.len(), 6);
    assert_eq!(incidents[0]["message"], "fault 3");
    assert_eq!(incidents[5]["recoveredAtTick"], Value::Null);
}
