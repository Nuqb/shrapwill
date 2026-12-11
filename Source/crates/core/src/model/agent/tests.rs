use super::*;
use crate::model::{Edit, Properties};
use serde_json::{json, Value};
use std::collections::BTreeSet;

#[test]
fn every_documented_example_parses_as_its_own_variant() {
    let mut names = BTreeSet::new();
    for doc in EDIT_DOCS {
        assert!(names.insert(doc.name), "duplicate entry {}", doc.name);
        assert!(doc.summary.len() >= 20, "{} needs a summary", doc.name);
        assert!(
            doc.fields.iter().all(|f| !f.doc.is_empty()),
            "{} has an undocumented field",
            doc.name
        );
        match (doc.example, doc.tool) {
            (Some(example), None) => {
                let value: Value = serde_json::from_str(example).unwrap();
                let edit =
                    normalize_edit(value).unwrap_or_else(|e| panic!("{} example: {e}", doc.name));
                assert_eq!(edit_doc(&edit).name, doc.name);
            }
            (None, Some(tool)) => assert!(!tool.is_empty()),
            _ => panic!("{} needs either an example or a preparing tool", doc.name),
        }
    }
}

#[test]
fn every_edit_is_described_in_the_assistant_manual() {
    let manual = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/assistant/editing.md"),
    )
    .expect("docs/assistant/editing.md");
    for doc in EDIT_DOCS {
        assert!(
            manual.contains(&format!("`{}`", doc.name)),
            "docs/assistant/editing.md does not mention `{}`",
            doc.name
        );
        if let Some(tool) = doc.tool {
            assert!(
                manual.contains(&format!("`{tool}`")),
                "manual lacks `{tool}`"
            );
        }
    }
}

/// Every key a clip's properties can serialize, written `group.member` for the
/// always-present groups.
fn property_keys() -> BTreeSet<String> {
    // Fill optional members so their keys appear.
    let props = Properties {
        scale_y: Some(1.),
        blend_mode: "multiply".into(),
        crop_preset: Some("Free".into()),
        effect_range: Some([0, 10]),
        effect_knobs: vec![None],
        letterbox_curves: Some(Box::default()),
        keyframes: Some(Box::default()),
        animation: Some(Box::default()),
        ..Properties::default()
    };
    let value = serde_json::to_value(&props).unwrap();
    let mut keys = BTreeSet::new();
    for (key, member) in value.as_object().unwrap() {
        keys.insert(key.clone());
        if ["video", "audio", "grade"].contains(&key.as_str()) {
            for inner in member.as_object().unwrap().keys() {
                keys.insert(format!("{key}.{inner}"));
            }
        }
    }
    // Optional groups without defaults to fill.
    for key in ["puppet", "speed", "shapeMask", "mask"] {
        keys.insert(key.into());
    }
    keys
}

#[test]
fn every_clip_property_is_documented() {
    let documented: BTreeSet<String> = PROPERTY_DOCS.iter().map(|d| d.key.to_string()).collect();
    let missing: Vec<_> = property_keys().difference(&documented).cloned().collect();
    assert!(
        missing.is_empty(),
        "undocumented clip properties: {missing:?}"
    );
    let stale: Vec<_> = documented.difference(&property_keys()).cloned().collect();
    assert!(
        stale.is_empty(),
        "documented properties that no longer exist: {stale:?}"
    );
}

#[test]
fn property_patches_change_only_named_fields() {
    let current = Properties::default();
    let next = apply_properties_patch(
        &current,
        &json!({"opacity": 0.5, "video": {"flipHorizontal": true}, "audio": {"pitch": 2.0}}),
    )
    .unwrap();
    assert_eq!(next.opacity, 0.5);
    assert!(next.video.flip_horizontal);
    assert_eq!(next.audio.pitch, 2.);
    assert_eq!(next.scale, current.scale);
    assert_eq!(next.audio.channels, current.audio.channels);
    let reset = apply_properties_patch(&next, &json!({"opacity": null})).unwrap();
    assert_eq!(reset.opacity, 1.);
}

#[test]
fn property_patches_reject_invalid_and_unknown_values() {
    let current = Properties::default();
    assert!(apply_properties_patch(&current, &json!({"opacity": 3.0})).is_err());
    let unknown = apply_properties_patch(&current, &json!({"opacty": 0.5})).unwrap_err();
    assert!(unknown.contains("opacty"), "{unknown}");
    let nested = apply_properties_patch(&current, &json!({"video": {"flip": true}})).unwrap_err();
    assert!(nested.contains("video.flip"), "{nested}");
    assert!(apply_properties_patch(&current, &json!({"blendMode": ""})).is_ok());
    assert!(apply_properties_patch(&current, &json!([1])).is_err());
}

#[test]
fn caption_cues_without_a_style_receive_the_plain_style() {
    let edit = normalize_edit(json!({
        "type": "add_captions",
        "cues": [{"start": 0, "end": 30, "speaker": {"id": "s", "name": "S"}, "text": "Hi"}]
    }))
    .unwrap();
    let Edit::AddCaptions { cues, .. } = edit else {
        panic!("expected captions");
    };
    assert_eq!(cues[0].style.title.color, "#ffffff");
}
