use super::*;

/// Adds an unlinked overlay track at the top with short clips at `starts`.
fn add_overlays(e: &mut Editor, starts: &[i64], duration: i64) {
    let mut overlay = e.project.tracks[0].clone();
    overlay.id = id();
    let template = overlay.clips[0].clone();
    overlay.clips = starts
        .iter()
        .map(|start| Clip {
            id: id(),
            link: None,
            start: *start,
            duration,
            ..template.clone()
        })
        .collect();
    e.project.tracks.insert(0, overlay);
}
fn clip_at(e: &Editor, track: usize, start: i64) -> String {
    e.project.tracks[track]
        .clips
        .iter()
        .find(|c| c.start == start)
        .unwrap()
        .id
        .clone()
}

#[test]
fn connected_clips_follow_the_main_clip_they_sit_over_when_magnetic_closes_a_gap() {
    let mut e = magnetic_fixture();
    add_overlays(&mut e, &[20, 130, 250], 20);
    e.apply(Edit::SetConnectedClips { enabled: true }).unwrap();
    let middle = clip_at(&e, 1, 100);
    let revision = e.revision;
    e.apply(Edit::Delete {
        ids: vec![middle],
        ripple: false,
    })
    .unwrap();
    assert_eq!(starts(&e, 1), vec![0, 100]);
    // Over the first clip: stays. Over the removed clip: lands at the cut.
    // Over the last clip: moves back with it.
    assert_eq!(starts(&e, 0), vec![20, 100, 150]);
    assert_eq!(e.revision, revision + 1);
    e.undo();
    assert_eq!(starts(&e, 0), vec![20, 130, 250]);
}

#[test]
fn other_tracks_stay_in_place_while_connected_clips_is_off() {
    let mut e = magnetic_fixture();
    add_overlays(&mut e, &[250], 20);
    let middle = clip_at(&e, 1, 100);
    e.apply(Edit::Delete {
        ids: vec![middle],
        ripple: false,
    })
    .unwrap();
    assert_eq!(starts(&e, 0), vec![250]);
}

#[test]
fn turning_on_the_magnetic_timeline_carries_connected_clips_with_the_closed_gap() {
    let mut e = magnetic_fixture();
    e.apply(Edit::SetMagneticTimeline { enabled: false })
        .unwrap();
    let (main_id, audio_id) = (
        e.project.tracks[0].id.clone(),
        e.project.tracks[1].id.clone(),
    );
    for track in [&main_id, &audio_id] {
        let t = e
            .project
            .tracks
            .iter_mut()
            .find(|t| &t.id == track)
            .unwrap();
        t.clips.retain(|c| c.start != 100);
    }
    add_overlays(&mut e, &[0, 210], 20);
    e.apply(Edit::SetConnectedClips { enabled: true }).unwrap();
    e.apply(Edit::SetMagneticTimeline { enabled: true })
        .unwrap();
    assert_eq!(starts(&e, 1), vec![0, 100]);
    assert_eq!(starts(&e, 0), vec![0, 110]);
}

#[test]
fn connected_clips_follow_a_magnetic_trim_and_locked_tracks_stay() {
    let mut e = magnetic_fixture();
    add_overlays(&mut e, &[230], 20);
    add_overlays(&mut e, &[240], 20);
    let locked = e.project.tracks[0].id.clone();
    e.project.tracks[0].locked = true;
    e.apply(Edit::SetConnectedClips { enabled: true }).unwrap();
    let first = clip_at(&e, 2, 0);
    e.apply(Edit::Trim {
        id: first,
        edge: "right".into(),
        frame: 50,
    })
    .unwrap();
    assert_eq!(starts(&e, 2), vec![0, 50, 150]);
    assert_eq!(starts(&e, 1), vec![180]);
    assert_eq!(e.project.tracks[0].id, locked);
    assert_eq!(starts(&e, 0), vec![240]);
}

#[test]
fn connected_clips_that_would_collide_leave_the_edit_undone_with_a_clear_reason() {
    let mut e = magnetic_fixture();
    add_overlays(&mut e, &[110, 150], 30);
    e.apply(Edit::SetConnectedClips { enabled: true }).unwrap();
    let middle = clip_at(&e, 1, 100);
    let error = e
        .apply(Edit::Delete {
            ids: vec![middle],
            ripple: false,
        })
        .unwrap_err();
    assert!(error.contains("Connected clips would overlap"), "{error}");
    assert_eq!(starts(&e, 1), vec![0, 100, 200]);
    assert_eq!(starts(&e, 0), vec![110, 150]);
}

#[test]
fn projects_without_the_setting_open_with_connected_clips_off() {
    let mut value = serde_json::to_value(Project::default()).unwrap();
    value.as_object_mut().unwrap().remove("connectedClips");
    let project: Project = serde_json::from_value(value).unwrap();
    assert!(!project.connected_clips);
}
