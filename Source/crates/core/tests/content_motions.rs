//! Content-pack motions resolve through the active pack and render in export.
mod support;
use cutline_core::{
    content_pack::{self, ContentPack},
    render, AnimationSettings,
};
use serde_json::json;
use support::{clip, is_red, layered, pixel, Fixture};

fn still(f: &Fixture, name: &str, color: &str) -> std::path::PathBuf {
    let path = f.dir.join(format!("{name}.png"));
    let source = format!("color=c={color}:s=64x64");
    f.run(
        &[
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            &source,
            "-frames:v",
            "1",
        ],
        &path,
    );
    path
}

fn grow_entry() -> serde_json::Value {
    // Ease-in-out growth from nothing to full size, in the source keyframe shape.
    let keys = json!([
        {"time": 0.0, "value": 0.0, "interpolation": 4, "rightDerivative": 0.5},
        {"time": 1.0, "value": 100.0, "interpolation": 8, "leftDerivative": 0.5}
    ]);
    json!({
        "id": "motion:clip:grow", "name": "Grow", "scene": "animation_scene_in",
        "category": "In", "titles": false, "duration": 1.0, "animation": null,
        "curves": {"Scale_x": keys, "Scale_y": keys}
    })
}

#[test]
fn pack_motions_list_sampled_curves_and_animate_exports() {
    let f = Fixture::new("motion-pack");
    let root = f.dir.join("pack");
    std::fs::create_dir_all(root.join("manifests")).unwrap();
    let manifest = json!({"version": 1, "entries": [grow_entry()]});
    std::fs::write(root.join("manifests/motions.json"), manifest.to_string()).unwrap();
    content_pack::install(ContentPack::open(&root).unwrap());

    let catalog = render::pack_motion_catalog();
    let grow = catalog.iter().find(|m| m.id == "motion:clip:grow").unwrap();
    let points = &grow.curves["Scale_x"];
    assert!(
        points.len() > 4,
        "Bezier curve sampled into {} points",
        points.len()
    );
    let middle = points.iter().find(|p| p[0] >= 0.5).unwrap();
    assert!((middle[1] - 50.).abs() < 1., "{middle:?}");

    let background = f.probe(&still(&f, "red", "red"));
    let top = f.probe(&still(&f, "white", "white"));
    let mut animated = clip(&top.id, 60);
    animated.props.animation = Some(Box::new(AnimationSettings {
        in_preset: "motion:clip:grow".into(),
        frames: 30,
        ..Default::default()
    }));
    let project = layered(
        (background.clone(), clip(&background.id, 60)),
        (top.clone(), animated.clone()),
    );
    let frames = f.export_frames(&project, "grow", &[0.0, 1.5]);
    assert!(is_red(pixel(&frames[0], 32, 32)), "starts invisible");
    assert_eq!(
        pixel(&frames[1], 32, 32).map(|c| c > 220),
        [true; 3],
        "ends full size"
    );

    // Shortened full-clip presets reach their final scale while the clip stays on screen.
    for (name, settings) in [
        (
            "combo",
            AnimationSettings {
                combo_preset: grow.id.clone(),
                combo_frames: Some(12),
                ..Default::default()
            },
        ),
        (
            "keyframe",
            AnimationSettings {
                keyframe: grow.id.clone(),
                keyframe_frames: Some(12),
                ..Default::default()
            },
        ),
    ] {
        let mut shortened = animated.clone();
        shortened.props.animation = Some(Box::new(settings));
        let project = layered(
            (background.clone(), clip(&background.id, 60)),
            (top.clone(), shortened),
        );
        let frames = f.export_frames(&project, name, &[0.0, 0.5]);
        assert!(is_red(pixel(&frames[0], 4, 4)));
        assert!(pixel(&frames[1], 4, 4).iter().all(|c| *c > 220), "{name}");
    }

    // A project naming a motion that is not installed still exports, without motion.
    let mut missing = animated;
    missing.props.animation.as_mut().unwrap().in_preset = "motion:clip:not-installed".into();
    let project = layered(
        (background.clone(), clip(&background.id, 60)),
        (top, missing),
    );
    project.validate().unwrap();
    let frames = f.export_frames(&project, "missing", &[0.0]);
    assert_eq!(pixel(&frames[0], 32, 32).map(|c| c > 220), [true; 3]);
}
