use super::*;

/// Two clips from the fixture: [0, 100) and [100, 300).
fn two_clips() -> (Editor, String, String) {
    let mut e = fixture();
    let first = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::Split {
        ids: vec![first.clone()],
        frame: 100,
    })
    .unwrap();
    let second = e.project.tracks[0].clips[1].id.clone();
    (e, first, second)
}

fn trim(ids: Vec<String>, edge: &str, frame: i64, ripple: bool) -> Edit {
    Edit::TrimToPlayhead {
        ids,
        edge: edge.into(),
        frame,
        ripple,
    }
}

fn span(e: &Editor, cid: &str) -> (i64, i64) {
    let (_, c) = e.project.clip(cid).unwrap();
    (c.start, c.duration)
}

#[test]
fn ripple_trim_start_closes_the_gap_in_one_undo_step() {
    let (mut e, _, second) = two_clips();
    e.apply(trim(vec![second.clone()], "left", 160, true))
        .unwrap();
    let clips = &e.project.tracks[0].clips;
    assert_eq!(clips.len(), 2);
    let kept = clips.iter().find(|c| c.start == 100).unwrap();
    assert_eq!(kept.duration, 140);
    assert!((kept.source_in - 160. / 30.).abs() < 1e-9);
    e.undo();
    assert_eq!(span(&e, &second), (100, 200));
    assert_eq!(e.project.tracks[0].clips.len(), 2);
}

#[test]
fn trim_end_without_ripple_leaves_a_gap() {
    let (mut e, first, second) = two_clips();
    e.apply(trim(vec![first.clone()], "right", 40, false))
        .unwrap();
    assert_eq!(span(&e, &first), (0, 40));
    assert_eq!(span(&e, &second), (100, 200));
}

#[test]
fn ripple_trim_end_pulls_later_clips_back() {
    let (mut e, first, second) = two_clips();
    e.apply(trim(vec![first.clone()], "right", 40, true))
        .unwrap();
    assert_eq!(span(&e, &first), (0, 40));
    assert_eq!(span(&e, &second), (40, 200));
}

#[test]
fn ripple_trim_start_keeps_linked_audio_in_sync() {
    let mut e = fixture();
    let video = e.project.tracks[0].clips[0].id.clone();
    e.apply(Edit::DetachAudio { id: video.clone() }).unwrap();
    e.apply(trim(vec![video], "left", 90, true)).unwrap();
    let v = &e.project.tracks[0].clips;
    let a = &e.project.tracks[1].clips;
    assert_eq!((v.len(), a.len()), (1, 1));
    assert_eq!((v[0].start, v[0].duration), (0, 210));
    assert_eq!((a[0].start, a[0].duration), (0, 210));
    assert!(v[0].link.is_some() && v[0].link == a[0].link);
}

#[test]
fn trim_to_playhead_needs_the_playhead_inside_a_clip() {
    let (mut e, first, _) = two_clips();
    assert!(e
        .apply(trim(vec![first.clone()], "left", 100, true))
        .is_err());
    assert_eq!(span(&e, &first), (0, 100));
}
