use super::*;

/// A project saved before layered titles existed: its title has no `template` key.
const LEGACY_PROJECT: &str = r##"{"version":1,"id":"p1","name":"Old","width":1920,"height":1080,
"fps":{"num":30,"den":1},"assets":[],"tracks":[{"id":"t1","name":"Video 1","kind":"video",
"locked":false,"muted":false,"visible":true,"clips":[{"id":"c1","mediaId":null,"name":"Hello",
"start":0,"duration":90,"sourceIn":0,"link":null,"audioEnabled":false,"props":{},
"title":{"text":"Hello","style":"plain","fontSize":72,"color":"#ffffff","imagePath":null},
"transition":null}]}]}"##;

fn templated_editor() -> (Editor, String) {
    let mut e = fixture();
    e.apply(Edit::AddTitle {
        track_id: String::new(),
        start: 0,
        style: "plain".into(),
    })
    .unwrap();
    let clip = &mut e.project.tracks[0].clips[0];
    let id = clip.id.clone();
    let mut title = clip.title.clone().unwrap();
    title.template = Some(Box::new(sample_template()));
    e.apply(Edit::SetTitle {
        id: id.clone(),
        title,
    })
    .unwrap();
    (e, id)
}

fn title_of(e: &Editor, id: &str) -> Title {
    e.project.clip(id).unwrap().1.title.clone().unwrap()
}

#[test]
fn legacy_titles_load_and_save_without_a_template() {
    let project: Project = serde_json::from_str(LEGACY_PROJECT).unwrap();
    project.validate().unwrap();
    let title = project.tracks[0].clips[0].title.as_ref().unwrap();
    assert!(title.template.is_none());
    let saved = serde_json::to_string(&project).unwrap();
    assert!(!saved.contains("template"));
    let reloaded: Project = serde_json::from_str(&saved).unwrap();
    assert_eq!(reloaded, project);
}

#[test]
fn layered_template_round_trips_through_project_json() {
    let (e, id) = templated_editor();
    let saved = serde_json::to_string(&e.project).unwrap();
    assert!(saved.contains("\"kind\":\"shape\"") && saved.contains("\"kind\":\"text\""));
    let reloaded: Project = serde_json::from_str(&saved).unwrap();
    reloaded.validate().unwrap();
    assert_eq!(reloaded, e.project);
    assert_eq!(title_of(&e, &id).template.unwrap().layers.len(), 2);
}

#[test]
fn template_json_uses_the_documented_shape() {
    let value = serde_json::to_value(sample_template()).unwrap();
    assert_eq!(value["canvas"]["fps"], 25.);
    assert_eq!(value["layers"][0]["kind"], "shape");
    assert_eq!(value["layers"][0]["transform"]["scaleX"], 1.);
    assert_eq!(value["layers"][1]["runs"][0]["fontFamily"], "Segoe UI");
    assert_eq!(value["layers"][1]["slot"], "headline");
    assert!(value["layers"][1].get("inAnim").is_none());
    let minimal = r##"{"version":1,"canvas":{"width":1920,"height":1080,"fps":25},"duration":5,
      "layers":[{"kind":"text","start":0,"end":5,"runs":[{"text":"Hi","fontFamily":"Pack Sans",
      "fontSize":96,"color":"#ffcc00"}],"inAnim":{"id":"MG_2d_09","duration":1}},
      {"kind":"media","start":0,"end":5,"video":{"sha256":"__SHA__","ext":"mp4"},
      "width":1920,"height":1080,"blend":"screen","keyframes":{"opacity":[{"time":0,"value":0,
      "interpolation":"bezier","outSlope":0.5},{"time":2,"value":1}]}}]}"##
        .replace("__SHA__", &"ab".repeat(32));
    let parsed: TitleTemplate = serde_json::from_str(&minimal).unwrap();
    assert_eq!(parsed.layers[1].common().blend, BlendMode::Screen);
    assert_eq!(parsed.layers[1].common().keyframes.opacity.len(), 2);
}

#[test]
fn template_validation_enforces_limits() {
    let valid = |template: TitleTemplate| {
        let mut project = Project::default();
        project.tracks[0].clips.push(Clip {
            id: id(),
            media_id: None,
            name: "T".into(),
            start: 0,
            duration: 30,
            source_in: 0.,
            link: None,
            audio_enabled: false,
            props: Properties::default(),
            title: Some(Title {
                template: Some(Box::new(template)),
                format: Default::default(),
                caption: None,
                ..Title::preset("plain".into())
            }),
            transition: None,
        });
        project.validate().is_ok()
    };
    assert!(valid(sample_template()));
    let mut crowded = sample_template();
    let layer = crowded.layers[0].clone();
    crowded.layers = vec![layer; 33];
    assert!(!valid(crowded));
    let mut unordered = sample_template();
    if let TemplateLayer::Shape(shape) = &mut unordered.layers[0] {
        let key = |time| Keyframe {
            time,
            value: 1.,
            interpolation: Interpolation::Linear,
            in_slope: 0.,
            out_slope: 0.,
        };
        shape.common.keyframes.opacity = vec![key(2.), key(1.)];
    }
    assert!(!valid(unordered));
    let mut orphan = sample_template();
    orphan.slots.clear();
    assert!(!valid(orphan));
    let mut long_text = sample_template();
    long_text.slots[0].text = "x".repeat(2001);
    assert!(!valid(long_text));
    let mut bad_blob = sample_template();
    bad_blob.fonts.push(TemplateFont {
        family: "Pack".into(),
        style: String::new(),
        weight: 400,
        sha256: "XYZ".into(),
        ext: "ttf".into(),
    });
    assert!(!valid(bad_blob));
    let mut endless = sample_template();
    endless.duration = 601.;
    assert!(!valid(endless));
    let mut overfilled = sample_template();
    if let TemplateLayer::Text(text) = &mut overfilled.layers[1] {
        text.runs[0].fill_opacity = 1.5;
    }
    assert!(!valid(overfilled));
}

#[test]
fn editing_a_text_slot_is_undoable_and_renames_the_clip() {
    let (mut e, id) = templated_editor();
    e.apply(Edit::SetTitleSlot {
        id: id.clone(),
        slot: "headline".into(),
        text: "Grand opening\nSaturday".into(),
    })
    .unwrap();
    let title = title_of(&e, &id);
    assert_eq!(
        title.template.as_ref().unwrap().slots[0].text,
        "Grand opening\nSaturday"
    );
    assert_eq!(title.text, "Grand opening\nSaturday");
    assert_eq!(e.project.clip(&id).unwrap().1.name, "Grand opening");
    e.undo();
    assert_eq!(title_of(&e, &id).template.unwrap().slots[0].text, "HELLO");
    let missing = Edit::SetTitleSlot {
        id: id.clone(),
        slot: "nope".into(),
        text: "x".into(),
    };
    assert!(e.apply(missing).is_err());
    let too_long = Edit::SetTitleSlot {
        id,
        slot: "headline".into(),
        text: "x".repeat(2001),
    };
    assert!(e.apply(too_long).is_err());
}

#[test]
fn adding_a_template_title_uses_its_length_and_first_slot_in_one_undo_step() {
    let mut e = fixture();
    let before = e
        .project
        .tracks
        .iter()
        .map(|t| t.clips.len())
        .sum::<usize>();
    e.apply(Edit::AddTemplateTitle {
        track_id: String::new(),
        start: 12,
        template: Box::new(sample_template()),
    })
    .unwrap();
    let clip = e
        .project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.title.as_ref().is_some_and(|t| t.template.is_some()))
        .unwrap()
        .clone();
    assert_eq!(clip.start, 12);
    assert_eq!(clip.duration, e.project.fps.frames(4.));
    assert_eq!(clip.name, "HELLO");
    let title = clip.title.unwrap();
    assert_eq!(title.text, "HELLO");
    assert_eq!(*title.template.unwrap(), sample_template());
    e.undo();
    let after = e
        .project
        .tracks
        .iter()
        .map(|t| t.clips.len())
        .sum::<usize>();
    assert_eq!(after, before);
    let mut invalid = sample_template();
    invalid.layers.clear();
    let rejected = e.apply(Edit::AddTemplateTitle {
        track_id: String::new(),
        start: 0,
        template: Box::new(invalid),
    });
    assert!(rejected.is_err());
}
