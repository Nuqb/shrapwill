use super::*;

#[test]
fn left_trim_extends_a_new_title_to_frame_zero() {
    let mut e = fixture();
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 45,
        style: "quick-text".into(),
    })
    .unwrap();
    let original = e.project.tracks[0].clips[0].clone();
    e.apply(Edit::Trim {
        id: original.id.clone(),
        edge: "left".into(),
        frame: -10,
    })
    .unwrap();
    let clip = e.project.clip(&original.id).unwrap().1;
    assert_eq!(clip.start, 0);
    assert_eq!(clip.duration, original.start + original.duration);
    assert_eq!(clip.source_in, 0.);
    e.undo();
    let restored = e.project.clip(&original.id).unwrap().1;
    assert_eq!(restored.start, original.start);
    assert_eq!(restored.duration, original.duration);
}

#[test]
fn automatic_titles_reuse_one_lane_and_find_free_space() {
    let mut e = fixture();
    for style in ["plain", "lower", "plain"] {
        e.apply(Edit::AddTitle {
            track_id: String::new(),
            start: 0,
            style: style.into(),
        })
        .unwrap();
    }
    assert_eq!(e.project.tracks.len(), 3);
    assert_eq!(
        e.project.tracks[0]
            .clips
            .iter()
            .map(|c| c.start)
            .collect::<Vec<_>>(),
        vec![0, 150, 300]
    );
    let title_track = e.project.tracks[0].id.clone();
    e.undo();
    assert_eq!(e.project.tracks[0].clips.len(), 2);
    e.project.tracks[0].clips.clear();
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 45,
        style: "plain".into(),
    })
    .unwrap();
    assert_eq!(e.project.tracks[0].id, title_track);
    assert_eq!(e.project.tracks.len(), 3);
    assert_eq!(e.project.tracks[0].clips[0].start, 45);
}

#[test]
fn title_drop_honors_explicit_lane_and_locks() {
    let mut e = fixture();
    e.apply(Edit::AddTrack {
        kind: "video".into(),
    })
    .unwrap();
    let track_id = e.project.tracks[0].id.clone();
    e.apply(Edit::AddTitle {
        track_id: track_id.clone(),
        start: 75,
        style: "lower".into(),
    })
    .unwrap();
    assert_eq!(e.project.tracks.len(), 3);
    assert_eq!(e.project.tracks[0].clips[0].start, 75);
    e.project.tracks[0].locked = true;
    assert!(e
        .apply(Edit::AddTitle {
            track_id,
            start: 0,
            style: "plain".into()
        })
        .is_err());
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 0,
        style: "plain".into(),
    })
    .unwrap();
    assert_eq!(e.project.tracks.len(), 4);
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 0,
        style: "plain".into(),
    })
    .unwrap();
    assert_eq!(e.project.tracks.len(), 4);
}

#[test]
fn apply_title_style_copies_a_look_to_its_track_or_every_unlocked_track() {
    let mut e = fixture();
    for start in [0, 200, 400] {
        e.apply(Edit::AddTitle {
            track_id: String::new(),
            start,
            style: "plain".into(),
        })
        .unwrap();
    }
    // Spread the titles over three tracks: home (source + caption), other, locked.
    let mut home = e.project.tracks[0].clone();
    let [source, _, _] = [0, 1, 2].map(|i| home.clips[i].id.clone());
    let mut other = home.clone();
    other.id = "other-track".into();
    other.clips = vec![home.clips.remove(1)];
    let mut locked = home.clone();
    locked.id = "locked-track".into();
    locked.locked = true;
    locked.clips = vec![home.clips.remove(1)];
    let mut caption = home.clips[0].clone();
    caption.id = "caption".into();
    caption.start = 600;
    caption.title.as_mut().unwrap().caption = Some(CaptionSpeaker {
        id: "s1".into(),
        name: "Speaker 1".into(),
    });
    home.clips.push(caption);
    let mut sibling = home.clips[0].clone();
    sibling.id = "sibling".into();
    sibling.start = 800;
    home.clips.push(sibling);
    {
        let title = home.clips[0].title.as_mut().unwrap();
        title.color = "#ff0000".into();
        title.font_size = 99.;
    }
    e.project.tracks[0] = home;
    e.project.tracks.push(other);
    e.project.tracks.push(locked);

    let look = |e: &Editor, id: &str| {
        let title = e.project.clip(id).unwrap().1.title.clone().unwrap();
        (title.color, title.font_size)
    };
    let red = ("#ff0000".to_string(), 99.);
    let track = |e: &Editor, id: &str| {
        e.project
            .tracks
            .iter()
            .find(|t| t.id == id)
            .unwrap()
            .clone()
    };
    let other_id = track(&e, "other-track").clips[0].id.clone();
    let locked_id = track(&e, "locked-track").clips[0].id.clone();

    e.apply(Edit::ApplyTitleStyle {
        id: source.clone(),
        scope: TitleStyleScope::Track,
    })
    .unwrap();
    assert_eq!(look(&e, "sibling"), red);
    assert_ne!(look(&e, "caption"), red, "captions keep their own look");
    assert_ne!(look(&e, &other_id), red);

    e.apply(Edit::ApplyTitleStyle {
        id: source,
        scope: TitleStyleScope::Project,
    })
    .unwrap();
    assert_eq!(look(&e, &other_id), red);
    assert_ne!(look(&e, &locked_id), red, "locked tracks are skipped");
    e.undo();
    assert_ne!(look(&e, &other_id), red);
}
