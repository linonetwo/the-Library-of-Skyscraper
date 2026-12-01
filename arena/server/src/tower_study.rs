//! Registered only with ARENA_TOWER_STUDY=1. No access to Session/Store or tokens.
use crate::store::Store;
use axum::{Json, Router, routing::get};
use skyscraper_arena_server::tower::study::held_study;

pub fn routes(app: Router<Store>, enabled: bool) -> Router<Store> {
    if !enabled {
        return app;
    }
    let study = held_study(); // Decode and validate once before accepting requests.
    app.route(
        "/api/studies/tower/well-m0",
        get(move || {
            let study = study.clone();
            async move { Json(serde_json::to_value(&*study).expect("serializable study")) }
        }),
    )
}
