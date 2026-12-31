use super::world::Team;
use skyscraper_arena_server::{PublishedScript, ScriptVersionList, ScriptVersionMetadata};

const RECENT_VERSIONS: usize = 12;

pub fn hash(script: &PublishedScript) -> &str {
    script.bundle["sourceHash"].as_str().unwrap()
}

fn metadata(script: &PublishedScript, tick: u64) -> ScriptVersionMetadata {
    ScriptVersionMetadata {
        source_hash: hash(script).to_owned(),
        entry: script.bundle["entry"].as_str().unwrap_or("main.ts").into(),
        created_at_tick: tick,
        parent_source_hash: None,
    }
}

impl Team {
    // Games saved before version history have a running program but no index.
    fn unindexed(&self) -> Option<ScriptVersionMetadata> {
        let p = self.program.as_ref()?;
        self.versions
            .is_empty()
            .then(|| metadata(&p.script, p.published))
    }

    pub fn index_active(&mut self) {
        if let Some(v) = self.unindexed() {
            self.versions.push_front(v);
        }
    }

    pub fn deploy_version(&mut self, script: &PublishedScript, tick: u64) {
        self.index_active();
        let version = match self
            .versions
            .iter()
            .position(|v| v.source_hash == hash(script))
        {
            Some(i) => self.versions.remove(i).unwrap(),
            None => ScriptVersionMetadata {
                parent_source_hash: self.program.as_ref().map(|p| hash(&p.script).to_owned()),
                ..metadata(script, tick)
            },
        };
        self.versions.push_front(version);
        self.versions.truncate(RECENT_VERSIONS);
    }

    pub fn script_versions(&self) -> ScriptVersionList {
        ScriptVersionList {
            active_source_hash: self.program.as_ref().map(|p| hash(&p.script).to_owned()),
            versions: self
                .unindexed()
                .into_iter()
                .chain(self.versions.iter().cloned())
                .collect(),
        }
    }
}
