use super::*;

#[test]
fn audio_defaults_roundtrip_undo_and_locked_edits() {
    let legacy: Properties = serde_json::from_str("{}").unwrap();
    assert_eq!(*legacy.audio, AudioSettings::default());
    let mut editor = fixture();
    let clip = editor.project.tracks[0].clips[0].clone();
    let mut props = clip.props.clone();
    props.audio.pitch = 4.;
    props.audio.ducking = true;
    props.audio.equalizer[3] = -2.;
    editor
        .apply(Edit::Properties {
            id: clip.id.clone(),
            props: props.clone(),
        })
        .unwrap();
    let restored: Project =
        serde_json::from_str(&serde_json::to_string(&editor.project).unwrap()).unwrap();
    assert_eq!(restored.tracks[0].clips[0].props, props);
    editor.undo();
    assert_eq!(editor.project.tracks[0].clips[0].props, clip.props);
    editor.redo();
    assert_eq!(editor.project.tracks[0].clips[0].props, props);
    editor.project.tracks[0].locked = true;
    props.audio.pitch = 3.;
    assert!(editor
        .apply(Edit::Properties { id: clip.id, props })
        .is_err());
    assert_eq!(editor.project.tracks[0].clips[0].props.audio.pitch, 4.);
}

#[test]
fn invalid_audio_rejects_the_whole_edit() {
    let mut editor = fixture();
    let clip = editor.project.tracks[0].clips[0].clone();
    let before = serde_json::to_string(&editor.project).unwrap();
    for a in [
        AudioSettings {
            pitch: f64::NAN,
            ..Default::default()
        },
        AudioSettings {
            balance: 2.,
            ..Default::default()
        },
        AudioSettings {
            channels: "file:outside".into(),
            ..Default::default()
        },
        AudioSettings {
            equalizer: [21.; 10],
            ..Default::default()
        },
        AudioSettings {
            voice_filter: "arbitrary-filter".into(),
            ..Default::default()
        },
        AudioSettings {
            duck_amount: f64::INFINITY,
            ..Default::default()
        },
        AudioSettings {
            hiss: -1.,
            ..Default::default()
        },
    ] {
        let mut props = clip.props.clone();
        props.audio = Box::new(a);
        assert!(editor
            .apply(Edit::Properties {
                id: clip.id.clone(),
                props
            })
            .is_err());
        assert_eq!(serde_json::to_string(&editor.project).unwrap(), before);
    }
}

fn level(id: &str, keys: &[[f64; 2]]) -> Vec<ClipLevel> {
    vec![ClipLevel {
        id: id.into(),
        keys: keys.to_vec(),
    }]
}
fn gain_keys(e: &Editor, id: &str) -> Vec<[f64; 2]> {
    let (_, clip) = e.project.clip(id).unwrap();
    clip.props
        .keyframes
        .as_ref()
        .map(|k| k.gain_db.iter().map(|k| [k.at, k.value]).collect())
        .unwrap_or_default()
}

#[test]
fn leveling_keyframes_volume_on_top_of_the_clip_in_one_undo_step() {
    let mut editor = fixture();
    let clip = editor.project.tracks[0].clips[0].clone();
    let mut props = clip.props.clone();
    props.gain_db = 3.;
    props.audio.normalize = true;
    editor
        .apply(Edit::Properties {
            id: clip.id.clone(),
            props,
        })
        .unwrap();
    let before = serde_json::to_string(&editor.project).unwrap();
    editor
        .apply(Edit::LevelClipsAudio {
            levels: level(&clip.id, &[[0., 0.], [5., -10.], [9., 0.]]),
        })
        .unwrap();
    assert_eq!(
        gain_keys(&editor, &clip.id),
        vec![[0., 3.], [5., -7.], [9., 3.]]
    );
    assert!(!editor.project.tracks[0].clips[0].props.audio.normalize);
    editor.undo();
    assert_eq!(serde_json::to_string(&editor.project).unwrap(), before);
}

#[test]
fn leveling_keeps_existing_volume_keyframes_and_their_curves() {
    let mut editor = fixture();
    let clip = editor.project.tracks[0].clips[0].clone();
    let mut props = clip.props.clone();
    props.keyframes = Some(Box::new(Keyframes {
        gain_db: vec![PropertyKeyframe {
            at: 2.,
            value: -6.,
            ease: "ease".into(),
            curve: None,
        }],
        ..Default::default()
    }));
    props.audio.normalize = true;
    editor
        .apply(Edit::Properties {
            id: clip.id.clone(),
            props,
        })
        .unwrap();
    editor
        .apply(Edit::LevelClipsAudio {
            levels: level(&clip.id, &[[0., 0.], [4., -4.]]),
        })
        .unwrap();
    assert_eq!(
        gain_keys(&editor, &clip.id),
        vec![[0., -6.], [2., -8.], [4., -10.]]
    );
    let (_, leveled) = editor.project.clip(&clip.id).unwrap();
    assert_eq!(
        leveled.props.keyframes.as_ref().unwrap().gain_db[1].ease,
        "ease"
    );
    let mut editor = fixture();
    let id = editor.project.tracks[0].clips[0].id.clone();
    let mut props = editor.project.tracks[0].clips[0].props.clone();
    props.audio.normalize = true;
    editor
        .apply(Edit::Properties {
            id: id.clone(),
            props,
        })
        .unwrap();
    editor
        .apply(Edit::LevelClipsAudio {
            levels: level(&id, &[]),
        })
        .unwrap();
    assert!(gain_keys(&editor, &id).is_empty());
    assert!(!editor.project.tracks[0].clips[0].props.audio.normalize);
}

#[test]
fn leveling_rejects_locked_silent_and_invalid_changes() {
    let mut editor = fixture();
    let clip = editor.project.tracks[0].clips[0].id.clone();
    editor
        .apply(Edit::AddTitle {
            track_id: String::new(),
            start: 0,
            style: "plain".into(),
        })
        .unwrap();
    let title = editor
        .project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.title.is_some())
        .unwrap()
        .id
        .clone();
    let before = serde_json::to_string(&editor.project).unwrap();
    let rejected = |editor: &mut Editor, levels: Vec<ClipLevel>| {
        assert!(editor.apply(Edit::LevelClipsAudio { levels }).is_err());
    };
    rejected(&mut editor, vec![]);
    rejected(&mut editor, level(&title, &[[0., -3.]]));
    rejected(&mut editor, level("missing", &[[0., -3.]]));
    rejected(&mut editor, level(&clip, &[[0., -40.]]));
    rejected(&mut editor, level(&clip, &[[0., f64::NAN]]));
    rejected(&mut editor, level(&clip, &[[2., -3.], [1., -3.]]));
    rejected(&mut editor, level(&clip, &[[999., -3.]]));
    assert_eq!(serde_json::to_string(&editor.project).unwrap(), before);
    let track = editor
        .project
        .tracks
        .iter_mut()
        .find(|t| t.clips.iter().any(|c| c.id == clip))
        .unwrap();
    track.locked = true;
    rejected(&mut editor, level(&clip, &[[0., -3.]]));
    assert!(gain_keys(&editor, &clip).is_empty());
}
