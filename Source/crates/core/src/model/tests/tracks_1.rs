use super::*;

#[test]
fn track_deletion_is_atomic_undoable_and_keeps_other_lane_content() {
    let mut e = fixture();
    let video = e.project.tracks[0].id.clone();
    let cid = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: cid.clone() }).unwrap();
    let audio = e.project.tracks[1].id.clone();
    e.apply(Edit::AddTrack {
        kind: "video".into(),
    })
    .unwrap();
    let extra = e.project.tracks[0].id.clone();
    let revision = e.revision;
    e.apply(Edit::DeleteTracks {
        ids: vec![audio, extra],
    })
    .unwrap();
    assert_eq!(e.project.tracks.len(), 1);
    assert_eq!(e.project.tracks[0].id, video);
    assert_eq!(e.project.tracks[0].clips[0].id, cid);
    assert_eq!(e.project.tracks[0].clips[0].link, None);
    assert_eq!(e.revision, revision + 1);
    e.undo();
    assert_eq!(e.project.tracks.len(), 3);
    assert!(e.project.clip(&cid).unwrap().1.link.is_some());
    e.redo();
    assert_eq!(e.project.tracks.len(), 1);
}

#[test]
fn locked_or_missing_tracks_cannot_be_partly_deleted() {
    let mut e = fixture();
    let ids: Vec<_> = e.project.tracks.iter().map(|t| t.id.clone()).collect();
    e.project.tracks[1].locked = true;
    let before = serde_json::to_value(&e.project).unwrap();
    assert!(e.apply(Edit::DeleteTracks { ids: ids.clone() }).is_err());
    assert_eq!(serde_json::to_value(&e.project).unwrap(), before);
    assert!(e
        .apply(Edit::DeleteTracks {
            ids: vec![ids[0].clone(), "missing".into()]
        })
        .is_err());
    assert_eq!(serde_json::to_value(&e.project).unwrap(), before);
    e.project.tracks[1].locked = false;
    e.apply(Edit::DeleteTracks { ids }).unwrap();
    assert!(e.project.tracks.is_empty());
    e.undo();
    assert_eq!(e.project.tracks.len(), 2);
}

#[test]
fn deleting_main_track_does_not_retime_the_new_main_lane() {
    let mut e = magnetic_fixture();
    let old_main = e.project.tracks[0].id.clone();
    let mut overlay = e.project.tracks[0].clone();
    overlay.id = id();
    overlay.clips.truncate(1);
    overlay.clips[0].id = id();
    overlay.clips[0].start = 180;
    overlay.clips[0].link = None;
    e.project.tracks.insert(0, overlay);
    e.apply(Edit::DeleteTracks {
        ids: vec![old_main],
    })
    .unwrap();
    assert_eq!(e.project.tracks[0].clips[0].start, 180);
}

#[test]
fn text_track_defaults_are_persistent_and_independent_of_caption_edits() {
    let mut e = fixture();
    e.apply(Edit::AddTrack {
        kind: "text".into(),
    })
    .unwrap();
    let track = e.project.tracks[0].id.clone();
    let mut preset = StaticTitle::caption_default();
    preset.preset_id = Some("dialogue".into());
    preset.title.font_size = 16.;
    preset.title.text = "First line".into();
    preset.seconds = 2.;
    preset.x = 0.12;
    let set = Edit::SetTextDefault {
        id: track.clone(),
        apply_existing: false,
        preset: Box::new(preset.clone()),
    };
    e.apply(set.clone()).unwrap();
    let insert = |start| Edit::AddTitle {
        track_id: track.clone(),
        start,
        style: "manual-caption".into(),
    };
    e.apply(insert(0)).unwrap();
    let clip = e.project.tracks[0].clips[0].clone();
    let mut override_title = clip.title.unwrap();
    assert_eq!(override_title.font_size, 16.);
    assert_eq!(override_title.text, "First line");
    assert!(override_title.caption.is_some());
    assert_eq!(clip.props.x, 0.12);
    assert_eq!(clip.duration, e.project.fps.frames(2.));
    override_title.font_size = 20.;
    e.apply(Edit::SetTitle {
        id: clip.id,
        title: override_title,
    })
    .unwrap();
    e.apply(insert(90)).unwrap();
    let project: Project =
        serde_json::from_value(serde_json::to_value(&e.project).unwrap()).unwrap();
    let lane = &project.tracks[0];
    assert_eq!(lane.text_default.as_deref(), Some(&preset));
    assert_eq!(lane.clips[0].title.as_ref().unwrap().font_size, 20.);
    assert_eq!(lane.clips[1].title.as_ref().unwrap().font_size, 16.);
    e.undo();
    assert_eq!(e.project.tracks[0].clips.len(), 1);
    e.project.tracks[0].locked = true;
    assert!(e.apply(set).is_err());
    assert!(e.apply(insert(90)).is_err());
}

#[test]
fn applying_text_defaults_updates_only_the_changed_style_in_one_undo_step() {
    let mut e = fixture();
    e.apply(Edit::AddTrack {
        kind: "text".into(),
    })
    .unwrap();
    let id = e.project.tracks[0].id.clone();
    e.apply(Edit::AddTitle {
        track_id: id.clone(),
        start: 0,
        style: "manual-caption".into(),
    })
    .unwrap();
    e.apply(Edit::AddTemplateTitle {
        track_id: id.clone(),
        start: 300,
        template: Box::new(sample_template()),
    })
    .unwrap();
    let clip = &mut e.project.tracks[0].clips[0];
    let title = clip.title.as_mut().unwrap();
    title.text = "Keep these words".into();
    title.font_size = 33.;
    title.format.background.color = "#123456".into();
    clip.props.video.flip_vertical = true;
    clip.props.rotation = 15.;
    // Legacy caption tracks may have no explicit preset.
    e.project.tracks[0].text_default = None;
    let before = e.project.clone();
    let mut next = StaticTitle::caption_default();
    next.title.text = "Preset sample".into();
    next.seconds = 2.;
    next.title.format.background.enabled = true;
    next.picture = Some(
        serde_json::from_value(serde_json::json!({
            "scale": 1, "rotation": 0, "opacity": 1, "video": { "flipHorizontal": true }
        }))
        .unwrap(),
    );
    let update = Edit::SetTextDefault {
        id,
        preset: Box::new(next.clone()),
        apply_existing: true,
    };
    e.apply(update.clone()).unwrap();
    let mut expected = before.clone();
    let clip = &mut expected.tracks[0].clips[0];
    clip.title.as_mut().unwrap().format.background.enabled = true;
    clip.props.video.flip_horizontal = true;
    expected.tracks[0].text_default = Some(Box::new(next));
    assert_eq!(e.project, expected);
    e.undo();
    assert_eq!(e.project, before);
    e.redo();
    assert_eq!(e.project, expected);
    e.project.tracks[0].locked = true;
    let locked = e.project.clone();
    assert!(e.apply(update).is_err());
    assert_eq!(e.project, locked);
}

#[test]
fn titles_moved_onto_a_text_track_take_its_default_style() {
    let mut e = fixture();
    for _ in 0..2 {
        e.apply(Edit::AddTrack {
            kind: "text".into(),
        })
        .unwrap();
    }
    let (target, source) = (
        e.project.tracks[0].id.clone(),
        e.project.tracks[1].id.clone(),
    );
    let mut preset = StaticTitle::caption_default();
    preset.title.color = "#ffcc00".into();
    preset.title.font_size = 41.;
    preset.x = 0.2;
    preset.y = -0.3;
    e.apply(Edit::SetTextDefault {
        id: target.clone(),
        preset: Box::new(preset.clone()),
        apply_existing: false,
    })
    .unwrap();
    e.apply(Edit::AddTitle {
        track_id: source.clone(),
        start: 0,
        style: "manual-caption".into(),
    })
    .unwrap();
    e.apply(Edit::AddTemplateTitle {
        track_id: source.clone(),
        start: 300,
        template: Box::new(sample_template()),
    })
    .unwrap();
    let plain = &mut e.project.tracks[1].clips[0];
    plain.title.as_mut().unwrap().text = "Keep these words".into();
    let ids: Vec<String> = e.project.tracks[1]
        .clips
        .iter()
        .map(|c| c.id.clone())
        .collect();
    let template_before = e.project.tracks[1].clips[1].title.clone();
    e.apply(Edit::Move {
        ids,
        delta: 0,
        target_track: Some(target),
    })
    .unwrap();
    let moved = &e.project.tracks[0].clips;
    let title = moved[0].title.as_ref().unwrap();
    assert_eq!(title.text, "Keep these words");
    assert_eq!(title.color, "#ffcc00");
    assert_eq!(title.font_size, 41.);
    assert!(title.caption.is_some());
    assert_eq!((moved[0].props.x, moved[0].props.y), (0.2, -0.3));
    assert_eq!(moved[1].title, template_before);
    e.undo();
    assert_eq!(e.project.tracks[1].clips.len(), 2);
}

#[test]
fn detached_audio_skips_busy_audio_tracks() {
    let mut e = fixture();
    let first = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: first }).unwrap();
    let busy = e.project.tracks[1].id.clone();
    let media = e.project.assets[0].id.clone();
    let video = e.project.tracks[0].id.clone();
    e.apply(Edit::AddClip {
        media_id: media,
        track_id: video,
        start: 300,
    })
    .unwrap();
    let second = e.project.tracks[0]
        .clips
        .iter()
        .find(|c| c.start == 300)
        .unwrap()
        .id
        .clone();
    // Occupy the first audio track where the second clip's audio would land.
    let mut blocker = e.project.tracks[1].clips[0].clone();
    blocker.id = id();
    blocker.link = None;
    blocker.start = 350;
    e.project.tracks[1].clips.push(blocker);

    e.apply(Edit::DetachAudio { id: second.clone() }).unwrap();

    let audio: Vec<_> = e
        .project
        .tracks
        .iter()
        .filter(|t| t.kind == "audio")
        .collect();
    assert_eq!(audio.len(), 2);
    assert_eq!(audio[0].id, busy);
    assert_eq!(audio[1].clips.len(), 1);
    assert_eq!(audio[1].clips[0].start, 300);
    assert!(!e.project.clip(&second).unwrap().1.audio_enabled);
}

#[test]
fn detached_audio_reuses_a_free_audio_track() {
    let mut e = fixture();
    let first = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: first }).unwrap();
    let media = e.project.assets[0].id.clone();
    let video = e.project.tracks[0].id.clone();
    e.apply(Edit::AddClip {
        media_id: media,
        track_id: video,
        start: 300,
    })
    .unwrap();
    let second = e.project.tracks[0].clips[1].id.clone();
    e.apply(Edit::DetachAudio { id: second }).unwrap();
    let audio: Vec<_> = e
        .project
        .tracks
        .iter()
        .filter(|t| t.kind == "audio")
        .collect();
    assert_eq!(audio.len(), 1);
    assert_eq!(audio[0].clips.len(), 2);
}
