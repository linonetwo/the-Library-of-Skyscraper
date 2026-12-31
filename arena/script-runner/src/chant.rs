//! Native, invocation-local evidence. Returned rule JSON cannot populate this collector.
use crate::protocol::{ChantRecord, ChantStep, Request};
use deno_core::{JsRuntime, v8};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{cell::RefCell, rc::Rc};

const STEP_LIMIT: usize = 8;

// Each synchronous recipe consumes the previous product in a single linear chain.
struct Recipe {
    export: &'static str,
    official: &'static str,
    ops: [&'static str; 3],
    observe: fn(&Value, &str, &str) -> Option<Value>,
}
const INK: Recipe = Recipe {
    export: "chantInkStrike",
    official: include_str!("../../script-sdk/skills/ink-strike.js"),
    ops: ["observe", "channel", "seal"],
    observe: |world, _, target| {
        let enemy = world["enemies"]
            .as_array()
            .and_then(|enemies| enemies.iter().find(|enemy| enemy["id"] == target));
        Some(json!({
            "enemyId": target,
            "roomId": enemy.and_then(|enemy| enemy.get("roomId")),
            "hp": enemy.and_then(|enemy| enemy["hp"].as_f64()).unwrap_or(0.0)
        }))
    },
};
const POINT_OPS: [&str; 3] = ["observe", "pipeline", "decorator"];
const BLINK: Recipe = Recipe {
    export: "chantBlink",
    official: include_str!("../../script-sdk/skills/blink.js"),
    ops: POINT_OPS,
    observe: |world, actor, target| observe_point(&world["blink"], "landings", actor, target),
};
const SLOW_NET: Recipe = Recipe {
    export: "chantSlowNet",
    official: include_str!("../../script-sdk/skills/slow-net.js"),
    ops: POINT_OPS,
    observe: |world, actor, target| observe_point(&world["slowNet"], "anchors", actor, target),
};
const FOLIO_BOLT: Recipe = Recipe {
    export: "chantFolioBolt",
    official: include_str!("../../script-sdk/skills/folio-bolt.js"),
    ops: POINT_OPS,
    observe: |world, actor, target| observe_point(&world["folioBolt"], "targets", actor, target),
};

fn observe_point(view: &Value, points: &str, actor: &str, target: &str) -> Option<Value> {
    if actor.is_empty() || view["actorId"] != actor || target.is_empty() {
        return None;
    }
    let point = view[points]
        .as_array()?
        .iter()
        .find(|p| p["id"] == target)?;
    Some(json!({
        "id": target,
        "x": point["x"].as_i64()?,
        "y": point["y"].as_i64()?,
        "z": point["z"].as_i64()?,
    }))
}

struct Invocation {
    recipe: &'static Recipe,
    record: ChantRecord,
    observation: Value,
    products: Vec<(usize, v8::Global<v8::Value>)>,
}
type Collector = Rc<RefCell<Invocation>>;

fn step(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(collector) = scope.get_slot::<Collector>().cloned() else {
        return;
    };
    let encoded = args.data().uint32_value(scope).unwrap_or(u32::MAX) as usize;
    let mut current = collector.borrow_mut();
    let ops = current.recipe.ops;
    if encoded / ops.len() != current.record.intent_index
        || current.record.steps.len() >= STEP_LIMIT
    {
        current.record.reason_code = Some("chant-mismatch".into());
        return;
    }
    let op = encoded % ops.len();
    let from = if op == 0 {
        None
    } else {
        current
            .products
            .iter()
            .find(|(_, product)| v8::Local::new(scope, product).strict_equals(args.get(0)))
            .map(|(index, _)| *index)
    };
    // Preserve the actual trace for diagnostics, even if the chain is already invalid.
    let index = current.record.steps.len();
    if op != index || from != op.checked_sub(1) {
        current.record.reason_code = Some("chant-mismatch".into());
    }
    current.record.steps.push(ChantStep {
        op: ops[op].into(),
        from,
    });
    if op + 1 < ops.len() {
        let value = if op == 0 {
            let text = v8::String::new(scope, &current.observation.to_string()).unwrap();
            v8::json::parse(scope, text).unwrap()
        } else {
            v8::Object::new(scope).into()
        };
        current
            .products
            .push((index, v8::Global::new(scope, value)));
        rv.set(value);
    }
}

struct Entry {
    function: v8::Global<v8::Value>,
    hash: String,
}

fn entry(runtime: &mut JsRuntime, request: &Request, recipe: &Recipe) -> Result<Entry, String> {
    let authored = runtime
        .execute_script(
            "arena:skill-export",
            format!("__arenaRule.{}", recipe.export),
        )
        .map_err(|e| e.to_string())?;
    {
        deno_core::scope!(scope, runtime);
        if v8::Local::new(scope, &authored).is_function() {
            return Ok(Entry {
                function: authored,
                hash: request.bundle.source_hash.clone(),
            });
        }
    }
    let code = format!(
        "(function(){{ {} ; return {}; }})()",
        recipe.official.replace("export function", "function"),
        recipe.export
    );
    let function = runtime
        .execute_script("arena:official", code)
        .map_err(|e| e.to_string())?;
    Ok(Entry {
        function,
        hash: format!("{:x}", Sha256::digest(recipe.official.as_bytes())),
    })
}

pub fn collect(
    runtime: &mut JsRuntime,
    request: &Request,
    decision: &Value,
) -> Result<Option<Vec<ChantRecord>>, String> {
    let casts = decision
        .get("intents")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, intent)| intent["type"] == "cast");
    let (mut ink, mut blink, mut slow_net, mut bolt) = (None, None, None, None);
    let mut records = Vec::new();
    for (intent_index, intent) in casts {
        let (recipe, cached) = match intent["skillId"].as_str() {
            Some("ink-strike") => (&INK, &mut ink),
            Some("blink") => (&BLINK, &mut blink),
            Some("slow-net") => (&SLOW_NET, &mut slow_net),
            Some("folio-bolt") => (&FOLIO_BOLT, &mut bolt),
            _ => continue,
        };
        let skill = match cached {
            Some(skill) => skill,
            None => cached.insert(entry(runtime, request, recipe)?),
        };
        let actor_id = intent["actorId"].as_str().unwrap_or_default().to_owned();
        let target_id = intent["targetId"].as_str().unwrap_or_default().to_owned();
        let tick = request.context["tick"].as_u64().unwrap_or_default();
        let observation = (recipe.observe)(&request.context["world"], &actor_id, &target_id);
        let record = ChantRecord {
            intent_index,
            actor_id: actor_id.clone(),
            target_id: target_id.clone(),
            observed_tick: tick,
            skill_source_hash: skill.hash.clone(),
            steps: Vec::new(),
            reason_code: None,
        };
        let Some(observation) = observation else {
            records.push(ChantRecord {
                reason_code: Some("chant-mismatch".into()),
                ..record
            });
            continue;
        };
        let collector;
        {
            deno_core::scope!(scope, runtime);
            let function =
                v8::Local::<v8::Function>::try_from(v8::Local::new(scope, &skill.function))
                    .map_err(|_| "Official chant is not callable".to_string())?;
            collector = Rc::new(RefCell::new(Invocation {
                record,
                recipe,
                observation,
                products: Vec::new(),
            }));
            scope.set_slot(collector.clone());
            let input_text = v8::String::new(
                scope,
                &json!({"actorId":actor_id,"targetId":target_id,"tick":tick}).to_string(),
            )
            .unwrap();
            let input = v8::json::parse(scope, input_text).unwrap();
            let api = v8::Object::new(scope);
            for (op, name) in recipe.ops.iter().enumerate() {
                let key = v8::String::new(scope, name).unwrap();
                let data = v8::Integer::new_from_unsigned(
                    scope,
                    (intent_index * recipe.ops.len() + op) as u32,
                );
                let callback = v8::Function::builder(step)
                    .data(data.into())
                    .build(scope)
                    .unwrap();
                api.set(scope, key.into(), callback.into());
            }
            let receiver = v8::undefined(scope).into();
            v8::tc_scope!(let caught, scope);
            let result = function.call(caught, receiver, &[input, api.into()]);
            if caught.has_terminated() {
                return Err("Chant execution terminated".into());
            }
            if result.is_none() || result.is_some_and(|result| result.is_promise()) {
                collector.borrow_mut().record.reason_code = Some("chant-error".into());
            }
        }
        runtime.v8_isolate().remove_slot::<Collector>();
        let mut record = collector.borrow().record.clone();
        if record.steps.len() != recipe.ops.len() && record.reason_code.is_none() {
            record.reason_code = Some("chant-mismatch".into());
        }
        records.push(record);
    }
    Ok((!records.is_empty()).then_some(records))
}
