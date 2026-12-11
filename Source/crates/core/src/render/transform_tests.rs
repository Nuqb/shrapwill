use crate::render::{plan::RenderClip, video};
use crate::{media, Clip, Keyframes, Project, Properties, PropertyKeyframe};

fn alpha_frame(props: Properties, offset: i64) -> Vec<u8> {
    let project = project();
    let clip = RenderClip {
        clip: Clip {
            id: "transform".into(),
            media_id: None,
            name: "Transform".into(),
            start: 0,
            duration: 60,
            source_in: 0.,
            link: None,
            audio_enabled: false,
            props,
            title: None,
            transition: None,
        },
        track_id: "video".into(),
        kind: "video".into(),
        source: String::new(),
        width: 64,
        height: 64,
        audible: false,
        preview_ready: true,
    };
    let placed = video::layer(&video::VideoInput {
        index: 0,
        source_index: Some(0),
        clip: &clip,
        project: &project,
        size: (64, 64),
        start: offset,
        frames: 1,
        lut: None,
        mask: None,
    })
    .unwrap();
    let chain = format!(
        "{};color=c=black@0:s=64x64,format=rgba[canvas];[canvas][v0]overlay=x={}:y={}:format=auto[out]",
        placed.chain, placed.x, placed.y
    );
    let args = media::strings(&[
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=white:s=64x64:d=0.1",
        "-filter_complex",
        &chain,
        "-map",
        "[out]",
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "pipe:1",
    ]);
    let ffmpeg =
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
    let pixels = media::capture(&ffmpeg, &args, &Default::default(), 64 * 64 * 4).unwrap();
    assert_eq!(pixels.len(), 64 * 64 * 4);
    pixels.chunks_exact(4).map(|rgba| rgba[3]).collect()
}

fn project() -> Project {
    Project {
        width: 64,
        height: 64,
        ..Default::default()
    }
}

#[test]
fn anchored_independent_scale_and_rounded_corners_affect_export_alpha() {
    let props = Properties {
        anchor_x: 16.,
        scale: 0.5,
        scale_y: Some(0.25),
        corner_radius: 0.25,
        ..Default::default()
    };
    let alpha = alpha_frame(props, 0);
    let at = |x: usize, y: usize| alpha[y * 64 + x];
    assert_eq!(at(15, 32), 0);
    assert_eq!(at(21, 26), 0);
    assert!(at(24, 32) > 245);
    assert!(at(52, 32) > 245);
    assert_eq!(at(40, 20), 0);
}

#[test]
fn motion_blur_samples_the_same_clip_local_time_across_export_intervals() {
    let key = |frame: f64, value| PropertyKeyframe {
        at: frame / project().fps.fps(),
        value,
        ease: String::new(),
        curve: None,
    };
    let mut props = Properties {
        scale: 0.5,
        keyframes: Some(Box::new(Keyframes {
            x: vec![key(0., 0.), key(1., 16.)],
            ..Default::default()
        })),
        ..Default::default()
    };
    let sharp = alpha_frame(props.clone(), 1);
    props.video.motion_blur_enabled = true;
    props.video.motion_blur = 1.;
    let blurred = alpha_frame(props.clone(), 1);
    let keys = props.keyframes.as_mut().unwrap();
    keys.motion_blur = vec![key(0., 0.), key(2., 1.)];
    keys.shutter_phase = vec![key(0., 0.), key(2., -360.)];
    keys.shutter_samples = vec![key(0., 2.), key(2., 7.)];
    let animated = alpha_frame(props.clone(), 1);
    let keys = props.keyframes.as_mut().unwrap();
    keys.motion_blur.clear();
    keys.shutter_phase.clear();
    keys.shutter_samples.clear();
    props.video.motion_blur = 0.5;
    props.video.shutter_phase = Some(-180.);
    props.video.shutter_samples = Some(5);
    assert_eq!(animated, alpha_frame(props, 1));
    assert_eq!(sharp[32 * 64 + 20], 0);
    assert!((70..100).contains(&blurred[32 * 64 + 20]));
    assert!(blurred[32 * 64 + 38] > 245);
}

/// The per-pixel transform `geq` used before per-frame warps: the reference result.
fn per_pixel_reference(clip: &Clip, offset: i64) -> String {
    let time = format!("N+{offset}");
    let sample = super::TransformSample {
        clip,
        time: &time,
        fps: project().fps.fps(),
        output_scale: 1.,
    };
    let setup = sample.coordinates();
    let xy = super::SAMPLE_XY;
    let opacity = format!(
        "({})*({})",
        sample.preset("Opacity"),
        sample.keyed("opacity", 1.)
    );
    let [r, g, b] = ["r", "g", "b"].map(|channel| format!("{setup}{channel}({xy})"));
    let a = format!(
        "{setup}if({},alpha({xy})*({opacity}),0)",
        super::SAMPLE_COVERAGE
    );
    format!(",pad=64:64:(ow-iw)/2:(oh-ih)/2:color=black@0,format=gbrap,geq=r='{r}':g='{g}':b='{b}':a='{a}':interpolation=bilinear,format=rgba")
}

/// RGBA frames of a patterned 40x24 picture through `transform`.
fn transformed_frames(transform: &str, frames: usize) -> Vec<u8> {
    let graph = format!("[0:v]format=rgba{transform}[out]");
    // Per-pixel references exceed the Windows command-line limit.
    let script = std::env::temp_dir().join(format!("transform-test-{}.txt", crate::model::id()));
    std::fs::write(&script, graph).unwrap();
    let args = media::strings(&[
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=40x24:r=30,format=rgba",
        "-filter_complex_script",
        &script.to_string_lossy(),
        "-map",
        "[out]",
        "-frames:v",
        &frames.to_string(),
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "pipe:1",
    ]);
    let ffmpeg =
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
    let size = frames * 64 * 64 * 4;
    let pixels = media::capture(&ffmpeg, &args, &Default::default(), size);
    let _ = std::fs::remove_file(&script);
    let pixels = pixels.unwrap();
    assert_eq!(pixels.len(), size);
    pixels
}

#[test]
fn per_frame_transforms_match_the_per_pixel_reference() {
    let key = |frame: f64, value, ease: &str| PropertyKeyframe {
        at: frame / project().fps.fps(),
        value,
        ease: ease.into(),
        curve: None,
    };
    let catalog: Vec<serde_json::Value> = serde_json::from_str(include_str!(
        "../../../../src/features/library/catalog/animation-presets.json"
    ))
    .unwrap();
    let entrance = catalog
        .iter()
        .find(|preset| preset["scene"] == "animation_scene_in")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    let props = Properties {
        anchor_x: 6.,
        anchor_y: -4.,
        animation: Some(Box::new(crate::AnimationSettings {
            in_preset: entrance.into(),
            frames: 8,
            ..Default::default()
        })),
        keyframes: Some(Box::new(Keyframes {
            x: vec![key(0., -20., "glide"), key(10., 6., "")],
            rotation: vec![key(0., 0., "ease"), key(12., 40., "")],
            scale: vec![key(0., 0.6, "backOut"), key(12., 1.2, "")],
            opacity: vec![key(0., 0.2, ""), key(12., 1., "")],
            ..Default::default()
        })),
        ..Default::default()
    };
    let clip = Clip {
        id: "transform".into(),
        media_id: None,
        name: "Transform".into(),
        start: 0,
        duration: 60,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props,
        title: None,
        transition: None,
    };
    let rc = RenderClip {
        clip: clip.clone(),
        track_id: "video".into(),
        kind: "video".into(),
        source: String::new(),
        width: 64,
        height: 64,
        audible: false,
        preview_ready: true,
    };
    let project = project();
    for (offset, whole_canvas) in [(0, true), (5, true), (0, false), (5, false)] {
        let placed = super::place(
            &video::VideoInput {
                index: 0,
                source_index: None,
                clip: &rc,
                project: &project,
                size: (64, 64),
                start: offset,
                frames: 12,
                lut: None,
                mask: None,
            },
            &super::Picture {
                size: (40, 24),
                content: None,
                whole_canvas,
            },
        )
        .unwrap();
        let warped = format!(
            "{},pad=64:64:{}:{}:color=black@0",
            placed.chain, placed.x, placed.y
        );
        assert!(warped.contains("perspective") && !warped.contains(super::SAMPLE_XY));
        let expected = transformed_frames(&per_pixel_reference(&clip, offset), 12);
        let actual = transformed_frames(&warped, 12);
        let worst = expected
            .iter()
            .zip(&actual)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(
            worst <= 2,
            "offset {offset}: largest channel difference {worst}"
        );
    }
}

#[test]
fn blur_samples_before_a_jump_show_the_picture_where_it_was() {
    let key = |frame: f64, value| PropertyKeyframe {
        at: frame / project().fps.fps(),
        value,
        ease: "hold".into(),
        curve: None,
    };
    let mut props = Properties {
        scale: 0.5,
        keyframes: Some(Box::new(Keyframes {
            x: vec![key(0., 0.), key(1., 16.)],
            ..Default::default()
        })),
        ..Default::default()
    };
    props.video.motion_blur_enabled = true;
    props.video.motion_blur = 0.5;
    // The shutter closes half a frame before the jump at frame 1.
    props.video.shutter_phase = Some(-360.);
    props.video.shutter_samples = Some(3);
    let alpha = alpha_frame(props, 1);
    assert!(alpha[32 * 64 + 18] > 245);
    assert_eq!(alpha[32 * 64 + 52], 0);
}

#[test]
fn titles_draw_only_their_text_unless_an_effect_changes_the_picture() {
    let image = std::env::temp_dir().join(format!("title-area-{}.png", crate::model::id()));
    let mut picture = resvg::tiny_skia::Pixmap::new(64, 64).unwrap();
    let white = resvg::tiny_skia::PremultipliedColorU8::from_rgba(255, 255, 255, 255).unwrap();
    for x in 20..40 {
        picture.pixels_mut()[30 * 64 + x] = white;
    }
    picture.save_png(&image).unwrap();
    let chain = |wave: f64| {
        let project = project();
        let clip = RenderClip {
            clip: Clip {
                id: "title".into(),
                media_id: None,
                name: "Title".into(),
                start: 0,
                duration: 60,
                source_in: 0.,
                link: None,
                audio_enabled: false,
                props: Properties {
                    anchor_x: 4.,
                    scale: 0.9,
                    wave,
                    ..Default::default()
                },
                title: Some(crate::Title {
                    text: "Title".into(),
                    style: "clean".into(),
                    font_size: 12.,
                    color: "#ffffff".into(),
                    image_path: None,
                    template: None,
                    format: Default::default(),
                    caption: None,
                }),
                transition: None,
            },
            track_id: "video".into(),
            kind: "video".into(),
            source: image.to_string_lossy().into_owned(),
            width: 64,
            height: 64,
            audible: false,
            preview_ready: true,
        };
        let input = video::VideoInput {
            index: 0,
            source_index: None,
            clip: &clip,
            project: &project,
            size: (64, 64),
            start: 0,
            frames: 10,
            lut: None,
            mask: None,
        };
        video::layer(&input).unwrap().chain
    };
    let (plain, waved) = (chain(0.), chain(0.5));
    let _ = std::fs::remove_file(&image);
    assert!(plain.contains(",crop=25:7:18:28,"), "{plain}");
    assert!(waved.contains("pad=66:66:1:1"), "{waved}");
}
