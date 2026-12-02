//! The boundary between deployment-approved map generation and ordinary setup.
use axum::http::StatusCode;
use skyscraper_arena_server::tower::{asset::TowerMap, binding::MapIdentity};
use std::collections::BTreeMap;
use std::sync::Arc;

use crate::store::{Error, error};

/// This process registers providers only from trusted deployment configuration.
/// It ships with no tournament recipe or arbitrary user-supplied generator.
#[derive(Clone, Default)]
pub struct TowerPacks(BTreeMap<String, Arc<dyn TowerPack>>);

pub struct PreparedMap {
    pub map: TowerMap,
    pub identity: MapIdentity,
}

pub trait TowerPack: Send + Sync {
    /// Produce one immutable map and finish generation/semantic/fairness
    /// validation before returning it. The seed and output stay server-side.
    fn prepare(&self, seed: u64) -> Result<PreparedMap, String>;
}

impl TowerPacks {
    // Composition interface for the production generator once it is implemented.
    #[allow(dead_code)]
    pub fn register(&mut self, pack_ref: String, pack: Arc<dyn TowerPack>) {
        self.0.insert(pack_ref, pack);
    }

    pub async fn prepare(&self, pack_ref: &str) -> Result<PreparedMap, Error> {
        let pack = self.0.get(pack_ref).cloned().ok_or_else(|| {
            error(
                StatusCode::SERVICE_UNAVAILABLE,
                "no approved tower map pack for that reference",
            )
        })?;
        tokio::task::spawn_blocking(move || {
            let mut random = [0_u8; 8];
            getrandom::fill(&mut random).map_err(|_| generation_error())?;
            let seed = u64::from_le_bytes(random);
            let prepared = pack.prepare(seed).map_err(|_| generation_error())?;
            if prepared.identity.seed_hex != format!("{seed:016x}") {
                return Err(generation_error());
            }
            Ok(prepared)
        })
        .await
        .map_err(|_| generation_error())?
    }
}

pub fn generation_error() -> Error {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "approved tower map generation failed",
    )
}
