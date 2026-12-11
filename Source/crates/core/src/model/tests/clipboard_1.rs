use super::*;

#[test]
fn clipboard_preserves_links_but_gives_pasted_clips_new_identity() {
    let mut e = fixture();
    let cid = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: cid.clone() }).unwrap();
    let old_link = e.project.tracks[0].clips[0].link.clone();
    e.copy_clips(std::slice::from_ref(&cid)).unwrap();
    let ids = e.paste_clips(360).unwrap();
    assert_eq!(ids.len(), 2);
    assert_ne!(e.project.tracks[0].clips[1].id, cid);
    assert_eq!(e.project.tracks[0].clips[1].start, 360);
    assert_eq!(
        e.project.tracks[0].clips[1].link,
        e.project.tracks[1].clips[1].link
    );
    assert_ne!(e.project.tracks[0].clips[1].link, old_link);
    e.undo();
    assert_eq!(e.project.tracks[0].clips.len(), 1);
}

#[test]
fn cut_and_locked_paste_are_transactional() {
    let mut e = fixture();
    let cid = e.project.tracks[0].clips[0].id.clone();
    e.clipboard_action("cut", &[cid], 0, None).unwrap();
    assert!(e.project.tracks[0].clips.is_empty());
    e.project.tracks[0].locked = true;
    assert!(e.paste_clips(60).is_err());
    assert!(e.project.tracks[0].clips.is_empty());
    e.project.tracks[0].locked = false;
    e.paste_clips(60).unwrap();
    assert_eq!(e.project.tracks[0].clips[0].start, 60);
}

#[test]
fn copied_title_pastes_on_selected_video_track_after_source_track_is_removed() {
    let mut e = fixture();
    let target = e.project.tracks[0].id.clone();
    e.apply(Edit::AddTrack {
        kind: "text".into(),
    })
    .unwrap();
    let source = e.project.tracks[0].id.clone();
    e.apply(Edit::AddTitle {
        track_id: source.clone(),
        start: 60,
        style: "plain".into(),
    })
    .unwrap();
    let title = e.project.tracks[0].clips[0].clone();
    e.copy_clips(std::slice::from_ref(&title.id)).unwrap();
    e.apply(Edit::DeleteTracks { ids: vec![source] }).unwrap();
    let before = e.project.clone();
    let pasted = e
        .clipboard_action("paste", &[], 400, Some(&target))
        .unwrap();
    let (track, clip) = e.project.clip(&pasted[0]).unwrap();
    assert_eq!(track.id, target);
    assert_eq!((clip.start, clip.duration), (400, title.duration));
    assert_ne!(clip.id, title.id);
    assert_eq!(clip.title.as_ref().unwrap().text, title.title.unwrap().text);
    e.undo();
    assert_eq!(e.project, before);
}

#[test]
fn selected_audio_track_receives_linked_audio_and_invalid_targets_are_atomic() {
    let mut e = fixture();
    let video = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: video.clone() }).unwrap();
    e.copy_clips(&[video]).unwrap();
    e.apply(Edit::AddTrack {
        kind: "text".into(),
    })
    .unwrap();
    e.apply(Edit::AddTrack {
        kind: "audio".into(),
    })
    .unwrap();
    let text = e.project.tracks[0].id.clone();
    let audio = e.project.tracks.last().unwrap().id.clone();
    e.project.tracks.last_mut().unwrap().locked = true;
    let before = e.project.clone();
    for target in [&audio, &text] {
        assert!(e.clipboard_action("paste", &[], 400, Some(target)).is_err());
        assert_eq!(e.project, before);
    }
    e.project.tracks.last_mut().unwrap().locked = false;
    let ids = e.clipboard_action("paste", &[], 400, Some(&audio)).unwrap();
    let (picture_track, picture) = e.project.clip(&ids[0]).unwrap();
    let (sound_track, sound) = e.project.clip(&ids[1]).unwrap();
    assert_eq!(picture_track.id, e.project.tracks[1].id);
    assert_eq!(sound_track.id, audio);
    assert!(picture.link.is_some());
    assert_eq!(picture.link, sound.link);
}
