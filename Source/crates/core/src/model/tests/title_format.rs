use super::*;

fn titled_editor() -> (Editor, String) {
    let mut e = fixture();
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 0,
        style: "plain".into(),
    })
    .unwrap();
    let id = e.project.tracks[0].clips[0].id.clone();
    (e, id)
}

fn title_of(e: &Editor, id: &str) -> Title {
    e.project.clip(id).unwrap().1.title.clone().unwrap()
}

#[test]
fn untouched_format_is_not_saved_and_old_titles_load() {
    let (e, id) = titled_editor();
    let saved = serde_json::to_string(&e.project).unwrap();
    assert!(!saved.contains("\"format\""));
    let reloaded: Project = serde_json::from_str(&saved).unwrap();
    assert!(title_of(&e, &id).format.is_default());
    assert_eq!(reloaded, e.project);
}

#[test]
fn formatting_edits_are_saved_and_undoable() {
    let (mut e, id) = titled_editor();
    let mut title = title_of(&e, &id);
    title.format.font_family = "Georgia".into();
    title.format.bold = Some(true);
    title.format.outline.enabled = true;
    title.format.shadow.enabled = true;
    title.format.background.spread = 12.;
    title.format.outline.opacity = 0.45;
    title.format.outline.blur = 4.;
    title.format.vertical_anchor = TitleVerticalAnchor::Bottom;
    title.format.glow.enabled = true;
    title.format.path.kind = TitlePathKind::Bezier;
    title.format.path.offset = 75.;
    title.format.perspective.enabled = true;
    title.format.perspective.y = 40.;
    title.format.text_case = "upper".into();
    e.apply(Edit::SetTitle {
        id: id.clone(),
        title: title.clone(),
    })
    .unwrap();
    let applied = title_of(&e, &id);
    assert_eq!(applied.format, title.format);
    let saved = serde_json::to_string(&e.project).unwrap();
    let reloaded: Project = serde_json::from_str(&saved).unwrap();
    reloaded.validate().unwrap();
    e.undo();
    assert!(title_of(&e, &id).format.is_default());
}

#[test]
fn invalid_formatting_is_rejected() {
    let (mut e, id) = titled_editor();
    let cases: [fn(&mut TitleFormat); 8] = [
        |f| f.font_family = "Bad' onload='x".into(),
        |f| f.text_case = "shout".into(),
        |f| f.align = "justify".into(),
        |f| f.outline.color = "red".into(),
        |f| f.shadow.blur = f64::NAN,
        |f| f.glow.intensity = 1.5,
        |f| f.path.offset = -1.,
        |f| f.perspective.y = 90.,
    ];
    for change in cases {
        let mut title = title_of(&e, &id);
        change(&mut title.format);
        let result = e.apply(Edit::SetTitle {
            id: id.clone(),
            title,
        });
        assert!(result.is_err());
    }
    assert!(title_of(&e, &id).format.is_default());
}

#[test]
fn aligning_a_title_clears_its_position_offset_in_one_step() {
    let (mut e, id) = titled_editor();
    let mut props = e.project.clip(&id).unwrap().1.props.clone();
    props.x = 120.;
    props.y = -39.;
    e.apply(Edit::Properties {
        id: id.clone(),
        props,
    })
    .unwrap();
    e.apply(Edit::AlignTitle {
        id: id.clone(),
        align: "center".into(),
        vertical_anchor: TitleVerticalAnchor::Middle,
    })
    .unwrap();
    let clip = e.project.clip(&id).unwrap().1;
    let format = &clip.title.as_ref().unwrap().format;
    assert_eq!((clip.props.x, clip.props.y), (0., 0.));
    assert_eq!(format.align, "center");
    assert_eq!(format.vertical_anchor, TitleVerticalAnchor::Middle);
    e.undo();
    assert_eq!(e.project.clip(&id).unwrap().1.props.y, -39.);
    let style = Edit::AlignTitle {
        id,
        align: "center".into(),
        vertical_anchor: TitleVerticalAnchor::Style,
    };
    assert!(e.apply(style).is_err());
}
