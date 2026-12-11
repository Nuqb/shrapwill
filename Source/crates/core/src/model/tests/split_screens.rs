use super::*;

fn asset(path: &str, width: u32, height: u32) -> MediaAsset {
    MediaAsset {
        id: id(),
        path: path.into(),
        name: path.into(),
        kind: "image".into(),
        duration: 5.,
        width,
        height,
        has_audio: false,
        preview_path: None,
        thumbnail_path: None,
        waveform: Default::default(),
        missing: false,
        alpha_codec: None,
        analysis: Default::default(),
    }
}

/// Template clips are built from JSON, as the library stores them.
fn layer(clip: serde_json::Value) -> TemplateTrack {
    serde_json::from_value(serde_json::json!({ "kind": "video", "clips": [clip] })).unwrap()
}

fn right_half(slide: bool) -> serde_json::Value {
    let rect = |l: f64, r: f64| serde_json::json!([[[l, 0.], [r, 0.], [r, 1.], [l, 1.]]]);
    let mut keys = vec![serde_json::json!({ "at": 1., "paths": rect(0.5, 1.) })];
    if slide {
        keys.insert(
            0,
            serde_json::json!({ "at": 0., "opacity": 1., "paths": rect(1., 1.5) }),
        );
    }
    serde_json::json!({ "keys": keys })
}

fn insert(e: &mut Editor, media: &MediaAsset, clip: serde_json::Value) -> String {
    let before: Vec<_> = e.project.tracks.iter().map(|t| t.id.clone()).collect();
    e.apply(Edit::InsertTemplate {
        name: "Split".into(),
        start: 0,
        assets: vec![media.clone()],
        layers: vec![layer(clip)],
    })
    .unwrap();
    let track = e
        .project
        .tracks
        .iter()
        .find(|t| !before.contains(&t.id))
        .unwrap();
    track.clips[0].id.clone()
}

#[test]
fn cells_cover_their_mask_and_refit_after_replacing_media() {
    let mut e = fixture();
    let slot = asset("slot.png", 1920, 1080);
    let id = insert(
        &mut e,
        &slot,
        serde_json::json!({ "start": 0., "duration": 5., "media": slot.id, "mask": right_half(true) }),
    );
    let (_, cell) = e.project.clip(&id).unwrap();
    let (w, h) = (f64::from(e.project.width), f64::from(e.project.height));
    assert!(
        (cell.props.x - w / 4.).abs() < 1e-6,
        "centered on the right half"
    );
    assert!(cell.props.y.abs() < 1e-6);
    // A 16:9 picture covering a half-width, full-height cell keeps its full height.
    assert!((cell.props.scale - 1.).abs() < 1e-6);
    assert_eq!(cell.props.mask.as_ref().unwrap().keys.len(), 2);

    let portrait = asset("portrait.png", 1080, 1920);
    e.project.assets.push(portrait.clone());
    e.apply(Edit::ReplaceMedia {
        id: id.clone(),
        media_id: portrait.id.clone(),
    })
    .unwrap();
    let (_, cell) = e.project.clip(&id).unwrap();
    // A portrait picture fits the frame height at scale 1, which already covers the
    // cell height; its width (h * 9/16) must reach the cell width (w / 2).
    let expected = (w / 2.) / (h * 1080. / 1920.);
    assert!((cell.props.scale - expected.max(1.)).abs() < 1e-6);
    assert!(
        cell.props.mask.is_some(),
        "replacing media keeps the cell mask"
    );
}

#[test]
fn property_edits_keep_masks_and_splits_keep_mask_timing() {
    let mut e = fixture();
    let slot = asset("slot.png", 1920, 1080);
    let id = insert(
        &mut e,
        &slot,
        serde_json::json!({ "start": 0., "duration": 5., "media": slot.id, "mask": right_half(true) }),
    );
    let mut props = e.project.clip(&id).unwrap().1.props.clone();
    props.mask = None;
    props.opacity = 0.5;
    e.apply(Edit::Properties {
        id: id.clone(),
        props,
    })
    .unwrap();
    let cell = e.project.clip(&id).unwrap().1;
    assert_eq!(cell.props.opacity, 0.5);
    assert!(cell.props.mask.is_some());

    let frame = e.project.fps.frames(0.5);
    e.apply(Edit::Split {
        ids: vec![id.clone()],
        frame,
    })
    .unwrap();
    let right = e
        .project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.start == frame && c.props.mask.is_some())
        .unwrap();
    let keys = &right.props.mask.as_ref().unwrap().keys;
    assert!(
        (keys[0].at + 0.5).abs() < 1e-9,
        "right part continues the slide"
    );
}

#[test]
fn frame_fit_overlays_stretch_to_the_frame_and_keep_their_mask() {
    let mut e = fixture();
    let square = asset("divider.png", 64, 64);
    let id = insert(
        &mut e,
        &square,
        serde_json::json!({ "start": 0., "duration": 5., "media": square.id, "fit": "frame", "mask": right_half(false) }),
    );
    let cell = e.project.clip(&id).unwrap().1;
    let (w, h) = (f64::from(e.project.width), f64::from(e.project.height));
    let fit = (w / 64.).min(h / 64.);
    assert!((64. * fit * cell.props.scale - w).abs() < 1e-6);
    assert!((64. * fit * cell.props.scale * cell.props.video.height_scale - h).abs() < 1e-6);
    assert_eq!((cell.props.x, cell.props.y), (0., 0.));
    assert!(cell.props.mask.is_some());
}

#[test]
fn projects_without_masks_serialize_unchanged() {
    let props = Properties::default();
    let text = serde_json::to_string(&props).unwrap();
    assert!(!text.contains("mask"));
    let parsed: Properties = serde_json::from_str(&text).unwrap();
    assert!(parsed.mask.is_none());
}
