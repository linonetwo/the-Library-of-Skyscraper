use crate::protocol::Request;
use deno_core::{JsRuntime, extension, op2, v8};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[op2(fast)]
fn op_map_random_word(#[string] key: &str) -> u32 {
    u32::from_be_bytes(Sha256::digest(key.as_bytes())[..4].try_into().unwrap())
}

extension!(arena_map, ops = [op_map_random_word]);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Context {
    seed_hex: String,
    zone_key: String,
    attempt: u32,
    #[serde(default)]
    volumes: Vec<Volume>,
    #[serde(default)]
    candidates: Vec<Candidate>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Volume {
    id: String,
    tags: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Candidate {
    id: String,
    op: String,
    volume_id: Option<String>,
    width_cells: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Operation {
    op: String,
    key: String,
    candidate_id: String,
    prefab_id: Option<String>,
}

pub fn evaluate(runtime: &mut JsRuntime, request: &Request) -> Result<Value, String> {
    let stage = request.stage.as_deref().ok_or("missing map stage")?;
    let permitted: &[&str] = match stage {
        "macro" => &["reserveVolume", "placeStartSector"],
        "layout" => &["stampRoom", "connectSockets", "cutSlab"],
        "span" => &["placeSpan", "placeLift"],
        "stock" => &["placeSlot", "spawnGroup"],
        _ => return Err("unknown map stage".into()),
    };
    let rule = request
        .rule_id
        .as_deref()
        .filter(|id| !id.is_empty())
        .ok_or("missing map rule id")?;
    let input: Context =
        serde_json::from_value(request.context.clone()).map_err(|e| e.to_string())?;
    if input.seed_hex.len() != 16
        || !input
            .seed_hex
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || input.zone_key.is_empty()
        || input.attempt >= 8
    {
        return Err("invalid map seed, zone or attempt".into());
    }

    let mut tags = BTreeMap::<_, Vec<_>>::new();
    let mut volume_ids = BTreeSet::new();
    for volume in &input.volumes {
        if volume.id.is_empty() || !volume_ids.insert(&volume.id) {
            return Err("invalid or duplicate map volume".into());
        }
        for tag in volume.tags.iter().collect::<BTreeSet<_>>() {
            tags.entry(tag).or_default().push(&volume.id);
        }
    }
    for ids in tags.values_mut() {
        ids.sort_unstable();
    }

    let mut allowed = BTreeMap::new();
    let mut bridges = BTreeMap::<_, BTreeMap<_, Vec<_>>>::new();
    for candidate in &input.candidates {
        if candidate.id.is_empty()
            || !permitted.contains(&candidate.op.as_str())
            || allowed.insert(&candidate.id, &candidate.op).is_some()
        {
            return Err("invalid, duplicate or out of stage map candidate".into());
        }
        if candidate.op == "placeSpan" {
            let volume = candidate
                .volume_id
                .as_ref()
                .filter(|id| volume_ids.contains(id))
                .ok_or("bridge candidate has no authorized volume")?;
            let width = candidate
                .width_cells
                .filter(|w| *w > 0)
                .ok_or("bridge candidate has invalid width")?;
            bridges
                .entry(volume)
                .or_default()
                .entry(width)
                .or_default()
                .push(&candidate.id);
        }
    }
    for by_width in bridges.values_mut() {
        for ids in by_width.values_mut() {
            ids.sort_unstable();
        }
    }
    let args = json!([
        stage,
        [
            json!(input.seed_hex),
            json!(stage),
            json!(rule),
            json!(input.zone_key),
            json!(input.attempt)
        ],
        tags,
        bridges
    ]);
    let literal = serde_json::to_string(&args.to_string()).map_err(|e| e.to_string())?;
    runtime
        .execute_script(
            "arena:map-platform",
            format!("{}(JSON.parse({literal}));", include_str!("map.js")),
        )
        .map_err(|e| e.to_string())?;
    runtime
        .execute_script("arena:map-bundle", request.bundle.code.clone())
        .map_err(|e| e.to_string())?;
    let output = runtime
        .execute_script("arena:generate-map", "__arenaMapGenerate()")
        .map_err(|e| e.to_string())?;
    let serialized = {
        deno_core::scope!(scope, runtime);
        v8::Local::new(scope, output).to_rust_string_lossy(scope)
    };
    if serialized.len() > 64 * 1024 {
        return Err("map operations exceed 64 KiB".into());
    }

    let operations: Vec<Operation> =
        serde_json::from_str(&serialized).map_err(|e| e.to_string())?;
    if operations.len() > 256 {
        return Err("map rule exceeds 256 operations".into());
    }
    let mut keys = BTreeSet::new();
    let mut normalized = Vec::with_capacity(operations.len());
    for (index, operation) in operations.into_iter().enumerate() {
        if operation.key.is_empty()
            || !keys.insert(operation.key.clone())
            || allowed.get(&operation.candidate_id).map(|op| op.as_str())
                != Some(operation.op.as_str())
            || operation.prefab_id.as_ref().is_some_and(String::is_empty)
        {
            return Err(format!("invalid map operation {index}: {}", operation.key));
        }
        let mut value = json!({ "op": operation.op, "key": operation.key, "candidateId": operation.candidate_id });
        if let Some(prefab) = operation.prefab_id {
            value["prefabId"] = json!(prefab);
        }
        normalized.push(value);
    }
    Ok(json!(normalized))
}
