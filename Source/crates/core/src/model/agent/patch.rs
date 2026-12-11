//! Partial property changes and edit defaults for the AI assistant.
use crate::model::{validation::validate_properties, Edit, Properties, StaticTitle};
use serde_json::{Map, Value};

/// Applies a JSON merge patch (RFC 7386): objects merge member by member,
/// `null` removes a member (restoring its default), anything else replaces.
pub fn merge_patch(target: &mut Value, patch: &Value) {
    let Value::Object(changes) = patch else {
        *target = patch.clone();
        return;
    };
    if !target.is_object() {
        *target = Value::Object(Map::new());
    }
    let members = target.as_object_mut().expect("target is an object");
    for (key, value) in changes {
        if value.is_null() {
            members.remove(key);
        } else {
            merge_patch(members.entry(key.clone()).or_insert(Value::Null), value);
        }
    }
}

/// Returns `current` with `patch` merged in, after the core's property checks.
/// Unknown property names are rejected so a misspelt key is never ignored.
pub fn apply_properties_patch(current: &Properties, patch: &Value) -> Result<Properties, String> {
    if !patch.is_object() {
        return Err("The property change must be a JSON object.".into());
    }
    let mut value = serde_json::to_value(current).map_err(|e| e.to_string())?;
    merge_patch(&mut value, patch);
    let next: Properties =
        serde_json::from_value(value.clone()).map_err(|e| format!("Invalid properties: {e}"))?;
    let canonical = serde_json::to_value(&next).map_err(|e| e.to_string())?;
    if let Some(key) = unknown_key(patch, &canonical, &value) {
        return Err(format!("Unknown clip property \"{key}\"."));
    }
    validate_properties(&next)?;
    Ok(next)
}

/// The first patched key that does not survive a round trip through `Properties`.
fn unknown_key(patch: &Value, canonical: &Value, merged: &Value) -> Option<String> {
    let changes = patch.as_object()?;
    for (key, change) in changes {
        if change.is_null() {
            continue;
        }
        let kept = canonical.get(key);
        // Defaulted members may be skipped when serialized; they still exist when
        // the merged value deserializes back to the same default.
        if kept.is_none() && merged.get(key).is_some_and(|v| !is_empty_default(v)) {
            return Some(key.clone());
        }
        if let (Some(inner), Some(kept), Some(merged)) = (change.as_object(), kept, merged.get(key))
        {
            if !inner.is_empty() && kept.is_object() {
                let nested = Value::Object(inner.clone());
                if let Some(child) = unknown_key(&nested, kept, merged) {
                    return Some(format!("{key}.{child}"));
                }
            }
        }
    }
    None
}

fn is_empty_default(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::String(s) => s.is_empty(),
        Value::Array(items) => items.is_empty(),
        _ => false,
    }
}

/// Parses an edit from the assistant, filling conveniences: caption cues
/// without a style receive the plain caption style.
pub fn normalize_edit(mut value: Value) -> Result<Edit, String> {
    if value.get("type").and_then(Value::as_str) == Some("add_captions") {
        let style =
            serde_json::to_value(StaticTitle::caption_default()).map_err(|e| e.to_string())?;
        if let Some(cues) = value.get_mut("cues").and_then(Value::as_array_mut) {
            for cue in cues.iter_mut().filter_map(Value::as_object_mut) {
                cue.entry("style").or_insert_with(|| style.clone());
            }
        }
    }
    serde_json::from_value(value).map_err(|e| format!("Invalid edit: {e}"))
}
