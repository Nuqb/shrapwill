mod support;
use cutline_core::{Edit, Editor, FrameRate, LetterboxCurves, Project, SlideCurve};
use support::{clip, is_red, pixel, Fixture, SIZE};

#[test]
fn bars_are_static_on_a_clip_and_slide_once_across_a_layer() {
    let fixture = Fixture::new("letterbox");
    let asset = fixture.probe(&fixture.background());
    let kind = "shrapwill_letterbox";
    let mut project = Project {
        width: SIZE,
        height: SIZE,
        fps: FrameRate { num: 30, den: 1 },
        ..Default::default()
    };
    let mut first = clip(&asset.id, 30);
    first.props.original_effect = kind.into();
    let mut second = clip(&asset.id, 15);
    second.start = 30;
    let mut third = clip(&asset.id, 45);
    third.start = 45;
    project.tracks[0].clips = vec![first, second, third];
    project.assets.push(asset);
    let mut editor = Editor::new(project);
    editor
        .apply(Edit::AddEffectLayer {
            effect: kind.into(),
            name: "Letterbox Bars".into(),
            track_id: String::new(),
            start: 15,
        })
        .unwrap();
    let layer = &mut editor.project.tracks[0].clips[0];
    layer.duration = 75;
    layer.props.effect_range = Some([15, 70]);
    layer.props.effect_knobs = vec![Some(25.), Some(1.), Some(1.), Some(1.), Some(0.4)];
    layer.props.letterbox_curves = Some(Box::new(LetterboxCurves {
        entrance: None,
        exit: Some(SlideCurve {
            ease: "bounceOut".into(),
            curve: None,
        }),
    }));
    let frames = fixture.export_frames(
        &editor.project,
        "bars",
        &[0., 0.9, 1., 1.5, 2., 2.4, 2.6, 2.8, 2.9],
    );
    for (frame, height) in frames.iter().zip([8, 8, 0, 8, 16, 16, 4, 0, 0]) {
        for y in 0..SIZE {
            let color = pixel(frame, SIZE / 2, y);
            if y < height || y >= SIZE - height {
                assert!(
                    color.iter().all(|&v| v < 32),
                    "expected black row {y}, got {color:?}"
                );
            } else {
                assert!(is_red(color), "expected picture at row {y}, got {color:?}");
            }
        }
    }
}
