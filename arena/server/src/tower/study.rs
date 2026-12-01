//! A public synthetic QA map, never a competitive session or a generated match.
use super::{
    asset::{Point, TowerMap},
    identity,
};
use serde::Serialize;
use std::sync::{Arc, OnceLock};

pub const SOURCE: &str = include_str!("../../../shared/tower-map/fixture-well.json");
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubjectPose {
    pub id: String,
    pub room_id: String,
    pub surface_id: String,
    pub point: Point,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TowerStudy {
    pub kind: &'static str,
    pub map_instance_id: String,
    pub geometry_hash: String,
    pub map: TowerMap,
    pub subject_poses: Vec<SubjectPose>,
    pub view_scope: &'static str,
}
impl TowerStudy {
    pub fn load() -> Result<Self, String> {
        let map = TowerMap::decode(SOURCE)?;
        let geometry_hash =
            identity::geometry_hash(&serde_json::to_value(&map).map_err(|e| e.to_string())?)?;
        let subject_poses = map
            .markers
            .iter()
            .map(|m| {
                let s = map
                    .surfaces
                    .iter()
                    .find(|s| s.id == m.surface_id)
                    .expect("validated marker surface");
                SubjectPose {
                    id: m.id.clone(),
                    room_id: s.room_id.clone(),
                    surface_id: s.id.clone(),
                    point: m.point.clone(),
                }
            })
            .collect();
        Ok(Self {
            kind: "towerStudy",
            map_instance_id: format!("study:well-m0:{geometry_hash}"),
            geometry_hash,
            map,
            subject_poses,
            view_scope: "public-fixture",
        })
    }
}
static STUDY: OnceLock<Arc<TowerStudy>> = OnceLock::new();
pub fn held_study() -> Arc<TowerStudy> {
    STUDY
        .get_or_init(|| Arc::new(TowerStudy::load().expect("valid embedded tower QA fixture")))
        .clone()
}
