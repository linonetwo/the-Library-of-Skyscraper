//! Version 1 whole-fixture identity, including markers and visual references.
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
const COLLECTIONS: &[&str] = &[
    "floors",
    "zones",
    "regions",
    "rooms",
    "volumes",
    "surfaces",
    "solids",
    "portals",
    "slots",
    "spawnSeats",
    "markers",
];
const REFERENCES: &[&str] = &[
    "floorIds",
    "volumeIds",
    "objectiveRefs",
    "roomIds",
    "entranceRefs",
    "slotRefs",
];
fn normalize(value: &Value, key: &str, root: bool) -> Result<Value, String> {
    Ok(match value {
        Value::Object(object) => {
            let mut entries: Vec<_> = object.iter().collect();
            entries.sort_by(|a, b| a.0.cmp(b.0));
            let mut out = Map::new();
            for (k, v) in entries {
                if !k.is_ascii() {
                    return Err("non-ASCII object key".into());
                }
                out.insert(k.clone(), normalize(v, k, root && key.is_empty())?);
            }
            Value::Object(out)
        }
        Value::Array(array) => {
            let mut out = array
                .iter()
                .map(|v| normalize(v, "", false))
                .collect::<Result<Vec<_>, _>>()?;
            if root && COLLECTIONS.contains(&key) {
                for v in &out {
                    if !v["id"].as_str().is_some_and(str::is_ascii) {
                        return Err("collection IDs must be ASCII".into());
                    }
                }
                out.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
                if out.windows(2).any(|w| w[0]["id"] == w[1]["id"]) {
                    return Err("duplicate collection ID".into());
                }
            } else if REFERENCES.contains(&key) {
                for v in &out {
                    if !v.as_str().is_some_and(str::is_ascii) {
                        return Err("references must be ASCII strings".into());
                    }
                }
                out.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
            } else if ["footprintRuns", "cellsOrStrip"].contains(&key) {
                out.sort_by_key(|v| (v["v"].as_i64(), v["uMin"].as_i64(), v["uMax"].as_i64()));
            } else if key == "edgeCells" {
                out.sort_by_key(|v| (v["v"].as_i64(), v["u"].as_i64()));
            }
            Value::Array(out)
        }
        Value::Number(n) => {
            if !n
                .as_i64()
                .is_some_and(|v| (-9_007_199_254_740_991..=9_007_199_254_740_991).contains(&v))
            {
                return Err("map values must be JS-safe integers".into());
            }
            value.clone()
        }
        _ => value.clone(),
    })
}
pub fn canonical_bytes(value: &Value) -> Result<Vec<u8>, String> {
    serde_json::to_vec(&normalize(value, "", true)?).map_err(|e| e.to_string())
}
pub fn geometry_hash(value: &Value) -> Result<String, String> {
    Ok(format!("{:x}", Sha256::digest(canonical_bytes(value)?)))
}
