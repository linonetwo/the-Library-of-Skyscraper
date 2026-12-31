use crate::{script_toolchain::compile_project, store::Error};
use serde_json::Value;
use sha2::{Digest, Sha256};
use skyscraper_arena_server::SourceProject;
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};
use tokio::sync::{OnceCell, Semaphore};

type Pending = Arc<OnceCell<Value>>;

/// Coalesce simultaneous deployments of the same preset without sharing a JS isolate
/// or team memory. The cache is process-local, so changing toolchains starts cold.
pub struct Compiler {
    recent: Mutex<VecDeque<([u8; 32], Pending)>>,
    slots: Semaphore,
}

impl Default for Compiler {
    fn default() -> Self {
        Self {
            recent: Default::default(),
            slots: Semaphore::new(2),
        }
    }
}

impl Compiler {
    fn lookup(&self, project: &SourceProject) -> Pending {
        let key: [u8; 32] = Sha256::digest(serde_json::to_vec(project).unwrap()).into();
        let mut recent = self.recent.lock().unwrap();
        if let Some((_, entry)) = recent.iter().find(|(k, _)| *k == key) {
            return entry.clone();
        }
        if recent.len() == 32 {
            recent.pop_front();
        }
        let entry = Arc::new(OnceCell::new());
        recent.push_back((key, entry.clone()));
        entry
    }

    pub async fn compile(&self, project: &SourceProject) -> Result<Value, Error> {
        let entry = self.lookup(project);
        let result = entry
            .get_or_try_init(|| async {
                let _slot = self.slots.acquire().await.unwrap();
                let mut compilation = compile_project(project).await?;
                if let Some(bundle) = compilation.get_mut("bundle").and_then(Value::as_object_mut) {
                    bundle.remove("sourceMap");
                }
                Ok::<_, Error>(compilation)
            })
            .await?;
        Ok(result.clone())
    }
}
