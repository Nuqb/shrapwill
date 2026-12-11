use super::*;
use std::sync::Arc;

#[test]
fn unsaved_changes_follow_project_content_and_the_last_save() {
    let mut editor = Editor::new(fixture().project);
    let original = editor.project.name.clone();
    let rename = |name: &str| Edit::Rename { name: name.into() };
    editor.apply(rename(&original)).unwrap();
    assert!(!editor.dirty);
    assert_eq!(editor.history(), (false, false));
    editor.apply(rename("First edit")).unwrap();
    assert!(editor.dirty);
    editor.undo();
    assert!(!editor.dirty);
    editor.apply(rename(&original)).unwrap();
    assert_eq!(editor.history(), (false, true));
    editor.redo();
    editor.mark_saved();
    editor.project.assets[0].thumbnail_path = Some("regenerated.png".into());
    editor.undo();
    assert!(editor.dirty);
    editor.redo();
    assert!(!editor.dirty);
    editor.apply(rename("Temporary")).unwrap();
    editor.apply(rename("First edit")).unwrap();
    assert!(!editor.dirty);

    let mut recovered = Editor::recovered(editor.project);
    recovered.apply(rename("Another edit")).unwrap();
    recovered.undo();
    assert!(recovered.dirty);
    recovered.mark_saved();
    assert!(!recovered.dirty);
}

#[test]
fn edits_and_history_share_immutable_waveforms_and_preserve_serialization() {
    let mut editor = fixture();
    editor.past.clear();
    editor.project.assets[0].waveform = vec![0.1, 0.5, 0.9].into();
    let waveform = editor.project.assets[0].waveform.clone();
    let before = serde_json::to_value(&editor.project).unwrap();
    editor
        .apply(Edit::Rename {
            name: "Renamed".into(),
        })
        .unwrap();
    assert!(Arc::ptr_eq(&waveform, &editor.project.assets[0].waveform));
    assert!(Arc::ptr_eq(&waveform, &editor.past[0].assets[0].waveform));
    editor.undo();
    assert_eq!(serde_json::to_value(&editor.project).unwrap(), before);
    editor.redo();
    assert!(Arc::ptr_eq(&waveform, &editor.project.assets[0].waveform));
    assert_eq!(
        before["assets"][0]["waveform"],
        serde_json::json!([0.1f32, 0.5f32, 0.9f32])
    );
}

#[test]
fn history_still_retains_at_most_one_hundred_edits() {
    let mut editor = fixture();
    for i in 0..120 {
        editor
            .apply(Edit::Rename {
                name: i.to_string(),
            })
            .unwrap();
    }
    assert_eq!(editor.past.len(), 100);
    let revision = editor.revision;
    editor.project.tracks[0].locked = true;
    assert!(editor
        .apply(Edit::Move {
            ids: vec![editor.project.tracks[0].clips[0].id.clone()],
            delta: 1,
            target_track: None
        })
        .is_err());
    assert_eq!(editor.revision, revision);
    assert_eq!(editor.past.len(), 100);
}
