use super::*;
const EFFECT: &str = "fx_color_glitch_3be6fbfd";

fn asset(kind: &str, path: &str, duration: f64) -> MediaAsset {
    MediaAsset {
        id: id(),
        path: path.into(),
        name: path.into(),
        kind: kind.into(),
        duration,
        width: 1920,
        height: 1080,
        has_audio: kind == "audio",
        preview_path: None,
        thumbnail_path: None,
        waveform: Default::default(),
        missing: false,
        alpha_codec: None,
        analysis: Default::default(),
    }
}
fn clip(start: f64, duration: f64, media: Option<&str>) -> TemplateClip {
    TemplateClip {
        start,
        duration,
        source_in: 0.,
        media: media.map(Into::into),
        text: media.is_none(),
        x: 0.25,
        y: -0.1,
        scale: 0.5,
        rotation: 10.,
        crop: [0.; 4],
        effect: None,
        transition: None,
        mask: None,
        fit: None,
        animation: None,
        speed: None,
        opacity: None,
        blend: None,
        keyframes: None,
        effect_layer: None,
        name: None,
        shape_mask: None,
        filter: None,
        id: None,
    }
}

#[test]
fn templates_insert_layers_as_new_tracks_in_one_undo_step() {
    let mut e = fixture();
    let tracks = e.project.tracks.len();
    let slot = asset("image", "slot.png", 5.);
    let music = asset("audio", "music.mp3", 3.);
    let (slot_id, music_id) = (slot.id.clone(), music.id.clone());
    let layers = vec![
        TemplateTrack {
            kind: "audio".into(),
            clips: vec![clip(0., 10., Some(&music_id))],
        },
        TemplateTrack {
            kind: "video".into(),
            clips: vec![clip(0., 2., Some(&slot_id)), clip(1.99, 2., Some(&slot_id))],
        },
        TemplateTrack {
            kind: "video".into(),
            clips: vec![clip(0.5, 1., None)],
        },
    ];
    e.apply(Edit::InsertTemplate {
        name: "Intro".into(),
        start: 30,
        assets: vec![slot, music],
        layers,
    })
    .unwrap();
    let p = &e.project;
    assert_eq!(p.tracks.len(), tracks + 3);
    // The top template layer (text) becomes the first track.
    let text = &p.tracks[0].clips[0];
    assert_eq!(text.title.as_ref().unwrap().text, TEXT_SLOT);
    assert_eq!(text.start, 45);
    assert_eq!(text.props.x, 0.25 * f64::from(p.width));
    assert_eq!(text.props.scale, 0.5);
    let slots = &p.tracks[1].clips;
    assert_eq!(slots.len(), 2);
    assert!(
        slots[1].start >= slots[0].start + slots[0].duration,
        "rounding overlap removed"
    );
    let audio = p.tracks.last().unwrap();
    assert_eq!(audio.kind, "audio");
    assert_eq!(audio.clips[0].duration, 90, "clipped to the music length");
    assert!(p.tracks[1].name.starts_with("Intro Video"));
    e.undo();
    assert_eq!(e.project.tracks.len(), tracks);
    assert!(!e.project.assets.iter().any(|a| a.path == "music.mp3"));
}

#[test]
fn templates_reuse_assets_already_in_the_project() {
    let mut e = fixture();
    let existing = e.project.assets[0].clone();
    let mut copy = existing.clone();
    copy.id = id();
    let layers = vec![TemplateTrack {
        kind: "video".into(),
        clips: vec![clip(0., 1., Some(&copy.id))],
    }];
    let assets = e.project.assets.len();
    e.apply(Edit::InsertTemplate {
        name: "Reuse".into(),
        start: 0,
        assets: vec![copy],
        layers,
    })
    .unwrap();
    assert_eq!(e.project.assets.len(), assets);
    assert_eq!(
        e.project.tracks[0].clips[0].media_id.as_ref(),
        Some(&existing.id)
    );
}

#[test]
fn empty_templates_are_rejected() {
    let mut e = fixture();
    let missing = vec![TemplateTrack {
        kind: "video".into(),
        clips: vec![clip(0., 1., Some("unknown"))],
    }];
    assert!(e
        .apply(Edit::InsertTemplate {
            name: "Empty".into(),
            start: 0,
            assets: vec![],
            layers: missing,
        })
        .is_err());
}

#[test]
fn replacing_a_slot_keeps_its_timing_and_placement() {
    let mut e = fixture();
    let slot = asset("image", "slot.png", 5.);
    let slot_id = slot.id.clone();
    e.apply(Edit::InsertTemplate {
        name: "Slots".into(),
        start: 0,
        assets: vec![slot],
        layers: vec![TemplateTrack {
            kind: "video".into(),
            clips: vec![clip(1., 4., Some(&slot_id))],
        }],
    })
    .unwrap();
    let placed = e.project.tracks[0].clips[0].clone();
    let footage = asset("video", "mine.mp4", 2.);
    let footage_id = footage.id.clone();
    e.project.assets.push(footage);
    e.apply(Edit::ReplaceMedia {
        id: placed.id.clone(),
        media_id: footage_id.clone(),
    })
    .unwrap();
    let replaced = &e.project.tracks[0].clips[0];
    assert_eq!(replaced.media_id.as_ref(), Some(&footage_id));
    assert_eq!(
        (replaced.start, replaced.props.x),
        (placed.start, placed.props.x)
    );
    assert_eq!(replaced.duration, 60, "limited to the 2 s replacement");
    let music = asset("audio", "music.mp3", 9.);
    let music_id = music.id.clone();
    e.project.assets.push(music);
    assert!(e
        .apply(Edit::ReplaceMedia {
            id: placed.id,
            media_id: music_id,
        })
        .is_err());
}

#[test]
fn template_clips_take_animation_presets_speed_length_and_ids() {
    let mut e = fixture();
    let sticker = asset("video", "sticker.webm", 10.);
    let media = sticker.id.clone();
    let mut item = clip(0., 2., Some(&media));
    item.speed = Some(TemplateSpeed {
        points: vec![[0., 1.5], [1., 1.]],
        source_seconds: 3.,
    });
    item.id = Some("ramp-clip".into());
    item.blend = Some("screen".into());
    item.opacity = Some(0.6);
    item.keyframes = Some(Keyframes {
        x: vec![
            PropertyKeyframe {
                at: 0.,
                value: -0.25,
                ease: String::new(),
                curve: None,
            },
            PropertyKeyframe {
                at: 1.,
                value: 0.25,
                ease: "ease".into(),
                curve: None,
            },
        ],
        ..Default::default()
    });
    let fade = "{A878EC0E-7104-4ded-AD3C-946BE84412C1}";
    item.animation = Some(TemplateAnimation {
        intro: Some(fade.into()),
        outro: None,
        seconds: 0.5,
    });
    let mut unknown = clip(3., 1., Some(&media));
    unknown.animation = Some(TemplateAnimation {
        intro: Some("not-a-preset".into()),
        outro: None,
        seconds: 0.5,
    });
    e.apply(Edit::InsertTemplate {
        name: "Ramp".into(),
        start: 0,
        assets: vec![sticker],
        layers: vec![TemplateTrack {
            kind: "video".into(),
            clips: vec![item, unknown],
        }],
    })
    .unwrap();
    let clips = &e.project.tracks[0].clips;
    assert_eq!(clips[0].id, "ramp-clip");
    assert_eq!(
        (clips[0].props.blend_mode.as_str(), clips[0].props.opacity),
        ("screen", 0.6)
    );
    assert_eq!(
        clips[0].duration, 90,
        "placed at its source length before retiming"
    );
    let animation = clips[0].props.animation.as_ref().unwrap();
    assert_eq!((animation.in_preset.as_str(), animation.frames), (fade, 15));
    assert!(
        clips[1].props.animation.is_none(),
        "unknown presets are left out"
    );
}

#[test]
fn effect_layers_are_media_less_clips_with_an_available_effect() {
    let mut e = fixture();
    assert!(e
        .apply(Edit::AddEffectLayer {
            effect: "not-an-effect".into(),
            name: "Nope".into(),
            track_id: String::new(),
            start: 0,
        })
        .is_err());
    e.apply(Edit::AddEffectLayer {
        effect: EFFECT.into(),
        name: "Glitch".into(),
        track_id: String::new(),
        start: 30,
    })
    .unwrap();
    let lane = &e.project.tracks[0];
    assert!(lane.name.starts_with("Effects"));
    let layer = &lane.clips[0];
    assert!(layer.is_effect_layer());
    assert_eq!((layer.name.as_str(), layer.start), ("Glitch", 30));
    let plan = crate::render::plan(&e.project, false).unwrap();
    let planned = plan.clips.iter().find(|c| c.clip.id == layer.id).unwrap();
    assert!(planned.source.is_empty());
}

#[test]
fn filters_can_be_placed_as_filter_clips() {
    let mut e = fixture();
    e.apply(Edit::AddEffectLayer {
        effect: "fx_glow_color_e15b2c00".into(),
        name: "Filter".into(),
        track_id: String::new(),
        start: 0,
    })
    .unwrap();
    let layer = &e.project.tracks[0].clips[0];
    assert!(layer.is_effect_layer());
    assert_eq!(layer.props.original_filter, "fx_glow_color_e15b2c00");
    assert!(layer.props.original_effect.is_empty());
}
