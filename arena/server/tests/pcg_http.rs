//! Run with `cargo test --locked --test pcg_http` from arena/server.
#![cfg(unix)]
#[allow(dead_code)]
mod common;

use common::Server;
use serde_json::{Value, json};

#[test]
fn generate_and_walk_over_real_http() {
    let dir = std::env::temp_dir().join(format!("arena-pcg-{}", uuid::Uuid::new_v4()));
    let server = Server::start(&dir);
    let recipe: Value =
        serde_json::from_str(include_str!("../../shared/pcg-default.json")).unwrap();
    let mut body = json!({
        "recipe": recipe, "seed": 42,
        "bounds": {"x": -1, "y": 0, "width": 3, "height": 1}
    });
    let generate = |path, input: &Value| {
        let (status, map) = server.request("POST", path, "", input.clone());
        assert_eq!(status, 200, "{map}");
        map
    };
    let map = generate("/api/pcg/generate", &body);
    assert_eq!(map["rooms"][1]["zone"], "fixed");
    assert_eq!(map["links"].as_array().unwrap().len(), 2);
    assert!(map.get("route").is_none());

    let mut walked = generate("/api/pcg/generate?from=pcg%3A-1%3A0&to=pcg%3A1%3A0", &body);
    assert_eq!(
        walked.as_object_mut().unwrap().remove("route"),
        Some(json!(["pcg:-1:0", "pcg:0:0", "pcg:1:0"]))
    );
    assert_eq!(walked, map);

    // Both endpoints exist, but the cropped tree needs a detour outside this row.
    body["bounds"] = json!({"x": 1, "y": 1, "width": 10, "height": 1});
    body["recipe"]["extraLinksPct"] = json!(0);
    let cropped = generate("/api/pcg/generate?from=pcg:1:1&to=pcg:10:1", &body);
    assert_eq!(cropped.get("route"), Some(&Value::Null));

    body["recipe"]["extraLinksPct"] = json!(101);
    let (status, error) = server.request("POST", "/api/pcg/generate", "", body);
    assert_eq!(status, 400);
    assert!(error["error"].as_str().unwrap().contains("extraLinksPct"));
    server.stop();
    // The authority also creates its season writer lock under this test's UUID.
    std::fs::remove_dir_all(dir).unwrap();
}
