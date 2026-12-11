use super::*;
use crate::model::merge::{merge, ChangeKind};

/// The base project, the agent's draft and the user's project, all starting equal.
fn three() -> (Project, Editor, Editor) {
    let e = fixture();
    let base = e.project.clone();
    (base.clone(), Editor::new(base.clone()), Editor::new(base))
}

fn first_clip(p: &Project) -> String {
    p.tracks[0].clips[0].id.clone()
}

fn set_props(e: &mut Editor, id: &str, change: impl FnOnce(&mut Properties)) {
    let mut props = e.project.clip(id).unwrap().1.props.clone();
    change(&mut props);
    e.apply(Edit::Properties {
        id: id.into(),
        props,
    })
    .unwrap();
}

#[test]
fn takes_agent_changes_and_keeps_user_changes() {
    let (base, mut agent, mut user) = three();
    let id = first_clip(&base);
    set_props(&mut agent, &id, |p| p.opacity = 0.5);
    user.apply(Edit::Rename {
        name: "Mine".into(),
    })
    .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project.name, "Mine");
    assert_eq!(merged.project.clip(&id).unwrap().1.props.opacity, 0.5);
    assert!(merged.skipped.is_empty());
    let change = &merged.changes.clips[0];
    assert_eq!(change.kind, ChangeKind::Changed);
    assert_eq!(change.fields[0].path, "props.opacity");
    assert_eq!(change.fields[0].previous, serde_json::json!(1.0));
    assert_eq!(merged.changes.count(), 1);
}

#[test]
fn unchanged_draft_leaves_user_project_alone() {
    let (base, agent, mut user) = three();
    let id = first_clip(&base);
    user.apply(Edit::Move {
        ids: vec![id],
        delta: 30,
        target_track: None,
    })
    .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project, user.project);
    assert!(merged.changes.is_empty());
}

#[test]
fn untouched_user_project_becomes_the_draft() {
    let (base, mut agent, user) = three();
    agent
        .apply(Edit::AddTrack {
            kind: "video".into(),
        })
        .unwrap();
    let id = first_clip(&base);
    set_props(&mut agent, &id, |p| p.scale = 2.);
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project, agent.project);
}

#[test]
fn user_wins_when_both_change_a_clip() {
    let (base, mut agent, mut user) = three();
    let id = first_clip(&base);
    set_props(&mut agent, &id, |p| p.opacity = 0.5);
    set_props(&mut user, &id, |p| p.scale = 2.);
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project, user.project);
    assert_eq!(merged.skipped.len(), 1);
    assert_eq!(merged.skipped[0].reason, "You changed this clip too.");
}

#[test]
fn deleted_on_one_side_and_edited_on_the_other_keeps_the_user_version() {
    let (base, mut agent, mut user) = three();
    let id = first_clip(&base);
    agent
        .apply(Edit::Delete {
            ids: vec![id.clone()],
            ripple: false,
        })
        .unwrap();
    set_props(&mut user, &id, |p| p.opacity = 0.2);
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project.clip(&id).unwrap().1.props.opacity, 0.2);
    assert_eq!(merged.skipped.len(), 1);

    let (base, mut agent, mut user) = three();
    set_props(&mut agent, &id_of(&base), |p| p.opacity = 0.2);
    user.apply(Edit::Delete {
        ids: vec![id_of(&base)],
        ripple: false,
    })
    .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert!(merged.project.clip(&id_of(&base)).is_none());
    assert_eq!(merged.skipped[0].reason, "You deleted this clip.");
}

fn id_of(p: &Project) -> String {
    first_clip(p)
}

#[test]
fn agent_removal_applies_when_user_left_the_clip_alone() {
    let (base, mut agent, user) = three();
    let id = first_clip(&base);
    agent
        .apply(Edit::Delete {
            ids: vec![id.clone()],
            ripple: false,
        })
        .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert!(merged.project.clip(&id).is_none());
    let change = &merged.changes.clips[0];
    assert_eq!((change.kind, change.start), (ChangeKind::Removed, Some(0)));
}

#[test]
fn new_tracks_and_clips_keep_their_draft_ids() {
    let (base, mut agent, mut user) = three();
    agent
        .apply(Edit::AddTrack {
            kind: "video".into(),
        })
        .unwrap();
    let new_track = agent
        .project
        .tracks
        .iter()
        .find(|t| !base.tracks.iter().any(|b| b.id == t.id))
        .unwrap()
        .id
        .clone();
    let media = base.assets[0].id.clone();
    agent
        .apply(Edit::AddClip {
            media_id: media,
            track_id: new_track.clone(),
            start: 0,
        })
        .unwrap();
    let new_clip = agent
        .project
        .tracks
        .iter()
        .find(|t| t.id == new_track)
        .unwrap()
        .clips[0]
        .id
        .clone();
    user.apply(Edit::AddTrack {
        kind: "audio".into(),
    })
    .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project.clip(&new_clip).unwrap().0.id, new_track);
    assert_eq!(merged.project.tracks.len(), user.project.tracks.len() + 1);
    let kinds: Vec<_> = merged.changes.tracks.iter().map(|t| t.kind).collect();
    assert_eq!(kinds, vec![ChangeKind::Added]);
    assert_eq!(merged.changes.clips[0].kind, ChangeKind::Added);
}

#[test]
fn linked_clips_are_skipped_together() {
    let (base, mut agent, mut user) = {
        let mut e = fixture();
        let id = first_clip(&e.project);
        e.apply(Edit::DetachAudio { id }).unwrap();
        let base = e.project.clone();
        (base.clone(), Editor::new(base.clone()), Editor::new(base))
    };
    let video = first_clip(&base);
    let audio = base
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.id != video)
        .unwrap()
        .id
        .clone();
    agent
        .apply(Edit::Move {
            ids: vec![video.clone()],
            delta: 60,
            target_track: None,
        })
        .unwrap();
    set_props(&mut user, &audio, |p| p.audio.balance = 0.5);
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project, user.project);
    assert!(merged.skipped.iter().any(|s| s.id == video));
}

#[test]
fn agent_clips_that_would_overlap_the_user_are_skipped() {
    let (base, mut agent, mut user) = three();
    let track = base.tracks[0].id.clone();
    let media = base.assets[0].id.clone();
    let add = Edit::AddClip {
        media_id: media,
        track_id: track,
        start: 1000,
    };
    agent.apply(add.clone()).unwrap();
    user.apply(add).unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert_eq!(merged.project, user.project);
    assert_eq!(merged.skipped[0].reason, "It would overlap your clips.");
}

#[test]
fn settings_merge_field_by_field() {
    let (base, mut agent, mut user) = three();
    agent
        .apply(Edit::SetConnectedClips { enabled: true })
        .unwrap();
    agent
        .apply(Edit::Rename {
            name: "Agent".into(),
        })
        .unwrap();
    user.apply(Edit::Rename {
        name: "User".into(),
    })
    .unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert!(merged.project.connected_clips);
    assert_eq!(merged.project.name, "User");
    assert_eq!(merged.skipped[0].kind, "setting");
    assert_eq!(merged.changes.settings[0].path, "connectedClips");
}

#[test]
fn track_header_changes_merge() {
    let (base, mut agent, mut user) = three();
    let track = base.tracks[0].id.clone();
    let set = |muted, locked| Edit::SetTrack {
        id: track.clone(),
        name: None,
        locked,
        muted,
        visible: None,
    };
    agent.apply(set(Some(true), None)).unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert!(merged.project.tracks[0].muted);
    assert_eq!(merged.changes.tracks[0].fields[0].path, "muted");
    user.apply(set(None, Some(true))).unwrap();
    let merged = merge(&base, &agent.project, &user.project).unwrap();
    assert!(!merged.project.tracks[0].muted);
    assert_eq!(merged.skipped[0].kind, "track");
}

#[test]
fn rebasing_twice_keeps_the_agent_work() {
    let (base, mut agent, mut user) = three();
    let id = first_clip(&base);
    set_props(&mut agent, &id, |p| p.opacity = 0.5);
    user.apply(Edit::Rename {
        name: "Mine".into(),
    })
    .unwrap();
    let rebased = merge(&base, &agent.project, &user.project).unwrap().project;
    // The rebased draft is merged against the same user project at accept time.
    let accepted = merge(&user.project, &rebased, &user.project).unwrap();
    assert_eq!(accepted.project, rebased);
    assert_eq!(accepted.changes.count(), 1);
}
