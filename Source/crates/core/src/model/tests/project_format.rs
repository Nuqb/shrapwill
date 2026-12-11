use super::*;

#[test]
fn format_change_preserves_linked_cuts_and_clipboard_time() {
    let mut editor = magnetic_fixture();
    let before = editor.project.clone();
    let first = before.tracks[0].clips[0].id.clone();
    editor.copy_clips(&[first]).unwrap();
    editor
        .apply(Edit::ProjectSettings {
            width: 1080,
            height: 1920,
            fps: FrameRate { num: 24, den: 1 },
        })
        .unwrap();
    assert_eq!(starts(&editor, 0), [0, 80, 160]);
    assert_eq!(starts(&editor, 1), [0, 80, 160]);
    assert_eq!(editor.project.duration(), 240);
    editor.undo();
    assert_eq!(editor.project, before);
    editor.redo();
    let ids = editor.paste_clips(240).unwrap();
    assert_eq!(editor.project.clip(&ids[0]).unwrap().1.duration, 80);
}

#[test]
fn unrepresentable_cut_leaves_project_intact() {
    let mut editor = fixture();
    let id = editor.project.tracks[0].clips[0].id.clone();
    editor
        .apply(Edit::Split {
            ids: vec![id],
            frame: 1,
        })
        .unwrap();
    let before = editor.project.clone();
    assert!(editor
        .apply(Edit::ProjectSettings {
            width: 1280,
            height: 720,
            fps: FrameRate { num: 10, den: 1 }
        })
        .is_err());
    assert_eq!(editor.project, before);
}

#[test]
fn projects_saved_with_older_imported_identifiers_keep_their_looks() {
    let older = serde_json::json!({
        "originalEffect": "older_color_glitch_3be6fbfd",
        "originalFilter": "older_1977_e9d923cf",
    });
    let props: Properties = serde_json::from_value(older).unwrap();
    assert_eq!(props.original_effect, "fx_color_glitch_3be6fbfd");
    assert_eq!(props.original_filter, "fx_1977_e9d923cf");

    let pack = serde_json::json!({"originalEffect": "older_script_3_not_built_in_83b00b10"});
    let props: Properties = serde_json::from_value(pack).unwrap();
    assert_eq!(
        props.original_effect,
        "older_script_3_not_built_in_83b00b10"
    );

    let mut title = serde_json::to_value(Title::preset("cinematic".into())).unwrap();
    for (saved, current) in [
        ("older_text_43c01156e9d7225f", "fx_text_43c01156e9d7225f"),
        ("cinematic", "cinematic"),
        ("lettering-unlisted_name", "lettering-unlisted_name"),
    ] {
        title["style"] = saved.into();
        let title: Title = serde_json::from_value(title.clone()).unwrap();
        assert_eq!(title.style, current);
    }
}
