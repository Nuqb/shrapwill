use super::*;
use crate::AnimationSettings;
use serde_json::json;

fn keys(value: serde_json::Value) -> Vec<RawKey> {
    serde_json::from_value(value).unwrap()
}
fn value_at(curve: &[CurveKey], t: f64) -> f64 {
    crate::render::test_curve_value(curve, t)
}

#[test]
fn bezier_handles_follow_segment_fractions_and_speeds() {
    // Scale from a downloaded "bounce zoom" motion (seconds); the expected
    // values were measured from that motion's own preview frames.
    let raw = keys(json!([
        {"time": 1.4, "value": 20.0, "interpolation": 15, "leftDerivative": 0.5, "rightDerivative": 0.5},
        {"time": 1.96, "value": 100.0, "interpolation": 13, "leftDerivative": 0.88888889, "leftDerivativeY": 533.54775306}
    ]));
    let curve = convert_curve(&raw, 1.96).unwrap();
    assert_eq!(curve[0].out_handle, Some([(1.4 + 0.5 * 0.56) / 1.96, 20.]));
    let arrive = curve[1].in_handle.unwrap();
    assert!((arrive[0] - (1.4 + 0.88888889 * 0.56) / 1.96).abs() < 1e-9);
    for (seconds, measured) in [(1.52, 23.0), (1.68, 36.3), (1.84, 62.7), (1.92, 84.0)] {
        let rendered = value_at(&curve, seconds / 1.96);
        assert!(
            (rendered - measured).abs() < 2.5,
            "{seconds}s: {rendered} vs {measured}"
        );
    }
}

#[test]
fn linear_keys_without_bezier_bits_stay_linear() {
    let raw = keys(json!([
        {"time": 0.0, "value": 10.0, "interpolation": 1, "rightDerivative": 50.0},
        {"time": 0.8, "value": 50.0, "interpolation": 1, "leftDerivative": 50.0, "leftDerivativeY": 7.0}
    ]));
    let curve = convert_curve(&raw, 0.8).unwrap();
    assert!(curve
        .iter()
        .all(|k| k.out_handle.is_none() && k.in_handle.is_none()));
    assert_eq!(curve[1].time, 1.);
}

#[test]
fn one_sided_bezier_uses_the_key_as_the_other_control_point() {
    let raw = keys(json!([
        {"time": 0.0, "value": 0.5, "interpolation": 4, "rightDerivative": 0.25, "rightDerivativeY": -0.1},
        {"time": 2.0, "value": 1.0, "interpolation": 1}
    ]));
    let curve = convert_curve(&raw, 2.0).unwrap();
    assert_eq!(curve[0].out_handle, Some([0.25, 0.45]));
    assert_eq!(curve[1].in_handle, Some([1.0, 1.0]));
}

#[test]
fn malformed_keys_are_rejected() {
    let backwards = keys(json!([{"time": 1.0, "value": 0.0}, {"time": 0.5, "value": 1.0}]));
    assert!(convert_curve(&backwards, 1.).is_none());
    let single = keys(json!([{"time": 0.0, "value": 3.0}]));
    assert_eq!(convert_curve(&single, 1.).unwrap().len(), 2);
}

#[test]
fn pack_ids_are_namespaced_and_bounded() {
    assert!(is_pack_id("motion:clip:Motion_In_Zoom_in"));
    assert!(!is_pack_id("motion:"));
    assert!(!is_pack_id("{A878EC0E-7104-4ded-AD3C-946BE84412C1}"));
    assert!(!is_pack_id("motion:../escape"));
    assert!(!is_pack_id(&format!("motion:{}", "a".repeat(200))));
}

#[test]
fn entries_parse_into_presets_or_visible_reasons() {
    let usable = parse_entry(&json!({
        "id": "motion:clip:zoom", "name": "Zoom", "scene": "animation_scene_in",
        "duration": 1.0, "titles": true,
        "curves": {"Scale_x": [{"time": 0.0, "value": 0.0}, {"time": 1.0, "value": 100.0}]}
    }))
    .unwrap();
    assert!(usable.preset.is_some() && usable.unavailable.is_none() && usable.titles);
    let unavailable = parse_entry(&json!({
        "id": "motion:text:wipe", "name": "Wipe", "scene": "animation_scene_in",
        "unavailable": "Needs per-character text animation."
    }))
    .unwrap();
    assert!(unavailable.preset.is_none());
    assert_eq!(
        unavailable.unavailable.as_deref(),
        Some("Needs per-character text animation.")
    );
    let unsupported = parse_entry(&json!({
        "id": "motion:clip:skew", "name": "Skew", "scene": "animation_scene_in",
        "curves": {"Skew": [{"time": 0.0, "value": 0.0}, {"time": 1.0, "value": 1.0}]}
    }))
    .unwrap();
    assert!(unsupported.unavailable.unwrap().contains("Skew"));
    assert!(
        parse_entry(&json!({"id": "bad", "name": "x", "scene": "animation_scene_in"})).is_none()
    );
}

#[test]
fn settings_accept_pack_ids_while_the_pack_is_missing() {
    let settings = AnimationSettings {
        in_preset: "motion:clip:not-installed".into(),
        ..Default::default()
    };
    assert!(settings.valid());
    let unknown = AnimationSettings {
        in_preset: "not-a-preset".into(),
        ..Default::default()
    };
    assert!(!unknown.valid());
}

#[test]
fn combo_motions_parse_and_fill_the_combo_slot() {
    let combo = parse_entry(&json!({
        "id": "motion:clip:Bounce_1",
        "name": "Bounce 1",
        "scene": "animation_scene_combo",
        "duration": 1.0,
        "curves": {"Opacity": [{"time": 0.0, "value": 0.0}, {"time": 1.0, "value": 100.0}]}
    }))
    .expect("combo scene is accepted");
    assert_eq!(combo.scene, "animation_scene_combo");
    assert!(combo.preset.is_some());
    let settings = AnimationSettings {
        combo_preset: "motion:clip:Bounce_1".into(),
        ..Default::default()
    };
    assert!(settings.valid());
    let saved = serde_json::to_value(&settings).unwrap();
    assert_eq!(saved["comboPreset"], "motion:clip:Bounce_1");
    // Projects saved before combos existed still load.
    let old: AnimationSettings = serde_json::from_value(
        json!({"keyframe": "", "inPreset": "", "outPreset": "", "frames": 30}),
    )
    .unwrap();
    assert!(old.combo_preset.is_empty());
}

#[test]
fn clip_motions_only_link_clip_motion_programs() {
    // No program with this kind is installed, so the link is dropped and the entry
    // (which has no curves) is reported unavailable instead of drawing nothing.
    let entry = parse_entry(&json!({
        "id": "motion:clip:Unknown",
        "name": "Unknown",
        "scene": "animation_scene_in",
        "shaderKind": "fx_script_28_not_installed"
    }))
    .unwrap();
    assert!(entry.shader_kind.is_none());
    assert!(entry.unavailable.is_some());
}
