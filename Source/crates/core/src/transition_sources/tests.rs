use super::*;
use std::fs;

fn pack_with(manifests: &[(&str, serde_json::Value)]) -> (PathBuf, ContentPack) {
    let root = std::env::temp_dir().join(format!("shrapwill-recipes-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(root.join("manifests")).unwrap();
    for (kind, entries) in manifests {
        let manifest = serde_json::json!({"version": 1, "entries": entries});
        fs::write(
            root.join("manifests").join(format!("{kind}.json")),
            manifest.to_string(),
        )
        .unwrap();
    }
    let pack = ContentPack::open(&root).unwrap();
    (root, pack)
}

fn recipe(kind: &str, family: &str) -> serde_json::Value {
    serde_json::json!({
        "kind": kind,
        "name": "Recipe",
        "family": family,
        "status": "shader",
        "sceneInputs": 1,
        "body": "vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}",
        "textures": [{
            "files": [{"sha256": "a".repeat(64), "ext": "mp4"}],
            "browserFrames": [{"sha256": "b".repeat(64), "ext": "webp"}],
            "format": "video"
        }],
        "cover": {"sha256": "c".repeat(64), "ext": "png"}
    })
}

#[test]
fn pack_manifests_add_recipes_without_replacing_compiled_ones() {
    let builtin_kind = builtin().keys().next().unwrap().clone();
    let (root, pack) = pack_with(&[
        (
            "overlays",
            serde_json::json!([
                recipe("pack_light_leak", "effect"),
                recipe(&builtin_kind, "effect")
            ]),
        ),
        (
            "transitions",
            serde_json::json!([recipe("local_pack_wipe", ""), {"kind": "broken"}]),
        ),
        (
            "effects",
            serde_json::json!([recipe("Not An Identifier", "effect")]),
        ),
    ]);
    let items = read_pack_recipes(&pack);
    let mut kinds: Vec<_> = items.keys().cloned().collect();
    kinds.sort();
    assert_eq!(kinds, ["local_pack_wipe", "pack_light_leak"]);
    let overlay = &items["pack_light_leak"];
    assert_eq!(overlay.family, "effect");
    assert_eq!(
        overlay.textures[0].files[0],
        TextureFile::Blob {
            sha256: "a".repeat(64),
            ext: "mp4".into()
        }
    );
    let _ = fs::remove_dir_all(root);
}

/// Checks an imported pack when `SHRAPWILL_TEST_CONTENT_PACK` names one; skipped otherwise.
#[test]
fn imported_pack_recipes_parse_and_resolve_their_media() {
    let Some(root) = std::env::var_os("SHRAPWILL_TEST_CONTENT_PACK") else {
        eprintln!("skipping imported pack check: SHRAPWILL_TEST_CONTENT_PACK is not set");
        return;
    };
    let pack = ContentPack::open(PathBuf::from(root)).unwrap();
    let items = read_pack_recipes(&pack);
    let listed: usize = RECIPE_MANIFESTS
        .iter()
        .filter_map(|kind| pack.manifest(kind))
        .flat_map(|manifest| manifest["entries"].as_array().cloned().unwrap_or_default())
        // Keyframe motions and unavailable placeholders carry no program body.
        .filter(|entry| entry.get("kind").is_some() && entry.get("body").is_some())
        .count();
    assert_eq!(items.len(), listed, "every listed recipe parses");
    for recipe in items.values() {
        for group in &recipe.textures {
            for file in &group.files {
                let path = native_texture_file(file, Some(&pack)).unwrap();
                assert!(std::path::Path::new(&path).is_absolute(), "{}", recipe.kind);
            }
        }
    }
}

#[test]
fn recipes_run_only_when_every_required_feature_is_implemented() {
    let mut timed = recipe("pack_timed_sequence", "effect");
    timed["requires"] = serde_json::json!(["analysis:source-person", "texture-timing:expression"]);
    timed["textures"][0] = serde_json::json!({
        "files": ["a.png", "b.png"],
        "timing": "expression",
        "expression": {"op": "uniform", "type": "float", "name": "u_global_time"}
    });
    let mut future = recipe("pack_future_feature", "effect");
    future["requires"] = serde_json::json!(["texture-timing:unknown-feature"]);
    let (root, pack) = pack_with(&[("effects", serde_json::json!([timed, future]))]);
    let items = read_pack_recipes(&pack);
    assert!(runnable(&items["pack_timed_sequence"]));
    assert!(!runnable(&items["pack_future_feature"]));
    // Timing fields reach the native helper's recipe unchanged.
    let group = serde_json::to_value(&items["pack_timed_sequence"].textures[0]).unwrap();
    assert_eq!(group["timing"], "expression");
    assert_eq!(group["expression"]["name"], "u_global_time");
    assert!(group.get("span").is_none() && group.get("loop").is_none());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn an_unavailable_pack_lists_no_recipes() {
    let pack = ContentPack::unavailable("Z:/missing pack");
    assert!(read_pack_recipes(&pack).is_empty());
}

#[test]
fn saved_pack_identifiers_stay_valid_but_unavailable_without_the_pack() {
    // Not compiled in and (in a test process) not installed in any pack.
    let kind = "local_pack_only_recipe_for_tests";
    assert!(content_identifier(kind));
    assert!(!content_identifier("Bad Kind"));
    assert!(!content_identifier(""));
    assert!(valid_property(kind, "effect"));
    assert!(!available_property(kind, "effect"));
    assert!(unavailable(kind));
    assert!(missing_pack_transition(kind));
    assert!(crate::creative::valid_transition(kind));
    // Built-in designs are unaffected.
    assert!(!unavailable("wipe_left"));
    assert!(!missing_pack_transition("wipe_left"));
    assert!(!unavailable(""));
}

#[test]
fn missing_recipes_names_clips_that_need_the_pack() {
    let mut project = crate::Project::default();
    let mut track = crate::Track {
        text_default: None,
        id: "v".into(),
        name: "Video".into(),
        kind: "video".into(),
        locked: false,
        muted: false,
        visible: true,
        clips: vec![],
    };
    let mut clip = crate::Clip {
        id: "c".into(),
        media_id: None,
        name: "Beach".into(),
        start: 0,
        duration: 30,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props: Default::default(),
        title: None,
        transition: None,
    };
    clip.props.original_effect = "local_pack_only_recipe_for_tests".into();
    track.clips.push(clip.clone());
    clip.id = "d".into();
    clip.name = "Wipe".into();
    clip.props.original_effect.clear();
    clip.transition = Some(crate::Transition {
        kind: "wipe_left".into(),
        frames: 10,
    });
    track.clips.push(clip);
    project.tracks.push(track);
    assert_eq!(missing_recipes(&project), ["Beach"]);
}
