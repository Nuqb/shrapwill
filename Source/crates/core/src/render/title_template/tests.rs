use super::*;
use crate::model::{sample_template, BlobRef, Interpolation, Keyframe, LayerCommon, TextAnimation};
use std::path::{Path, PathBuf};

struct NoAssets;
impl TemplateAssets for NoAssets {
    fn blob(&self, _: &str, _: &str) -> Option<PathBuf> {
        None
    }
}

fn key(time: f64, value: f64, interpolation: Interpolation) -> Keyframe {
    Keyframe {
        time,
        value,
        interpolation,
        in_slope: 0.,
        out_slope: 0.,
    }
}

fn alpha_at(frame: &[u8], width: u32, x: u32, y: u32) -> u8 {
    frame[((y * width + x) * 4 + 3) as usize]
}

/// Sum of alpha in the columns `from..to` of a frame.
fn coverage(frame: &[u8], size: (u32, u32), from: u32, to: u32) -> u64 {
    (0..size.1)
        .flat_map(|y| (from..to).map(move |x| (x, y)))
        .map(|(x, y)| alpha_at(frame, size.0, x, y) as u64)
        .sum()
}

fn text_common(template: &mut crate::TitleTemplate) -> &mut crate::model::TextLayer {
    match &mut template.layers[1] {
        crate::TemplateLayer::Text(text) => text,
        _ => unreachable!("sample layer 1 is text"),
    }
}

#[test]
fn keyframes_interpolate_linear_hold_and_bezier() {
    let linear = [
        key(0., 0., Interpolation::Linear),
        key(2., 100., Interpolation::Linear),
    ];
    assert_eq!(evaluate(&linear, -1., 5.), 0.);
    assert_eq!(evaluate(&linear, 1., 5.), 50.);
    assert_eq!(evaluate(&linear, 9., 5.), 100.);
    assert_eq!(evaluate(&[], 1., 5.), 5.);
    let hold = [
        key(0., 10., Interpolation::Hold),
        key(1., 20., Interpolation::Hold),
    ];
    assert_eq!(evaluate(&hold, 0.99, 0.), 10.);
    assert_eq!(evaluate(&hold, 1., 0.), 20.);
    // Slopes equal to the chord make a Hermite segment a straight line.
    let mut bezier = [
        key(0., 0., Interpolation::Bezier),
        key(2., 100., Interpolation::Bezier),
    ];
    bezier[0].out_slope = 50.;
    bezier[1].in_slope = 50.;
    assert!((evaluate(&bezier, 0.5, 0.) - 25.).abs() < 1e-9);
    // Flat tangents ease in and out: slow near the ends, symmetric about the middle.
    bezier[0].out_slope = 0.;
    bezier[1].in_slope = 0.;
    assert!(evaluate(&bezier, 0.2, 0.) < 10.);
    assert!((evaluate(&bezier, 1., 0.) - 50.).abs() < 1e-9);
}

#[test]
fn typewriter_reveals_characters_in_order() {
    let type_on = animator("MG_2d_05").expect("typewriter is registered");
    let shown: Vec<f64> = (0..4).map(|i| type_on(i, 4, 0.5).opacity).collect();
    assert_eq!(shown, vec![1., 1., 0., 0.]);
    assert!((0..4).all(|i| type_on(i, 4, 0.).opacity == 0.));
    let verbatim = animator("MG_2d_09").expect("appearing verbatim is registered");
    assert!(verbatim(0, 5, 0.3).opacity > verbatim(4, 5, 0.3).opacity);
    for id in supported_ids().filter(|id| animator(id).is_some()) {
        let animate = animator(id).unwrap();
        for index in 0..5 {
            let settled = animate(index, 5, 1.);
            assert_eq!(settled.opacity, 1., "{id} must settle visible");
            assert!(
                settled.dx.abs() < 1e-9 && settled.dy.abs() < 1e-9,
                "{id} must settle in place"
            );
            assert!(
                (settled.scale - 1.).abs() < 1e-9 && (settled.stretch_x - 1.).abs() < 1e-9,
                "{id} must settle at full size"
            );
            assert!(settled.rotation.abs() < 1e-9, "{id} must settle upright");
            assert_eq!(animate(index, 5, 0.).opacity, 0., "{id} must start hidden");
        }
    }
    assert!(animator("MG_2d_99").is_none());
    assert!(
        animator("type writer").is_some(),
        "stored ids match without case"
    );
}

#[test]
fn new_character_animators_move_as_named() {
    let at = |id: &str, index: usize, reveal: f64| animator(id).unwrap()(index, 4, reveal);
    // Vertical rotation turns characters in from the last one, squeezed horizontally.
    let turning = at("MG_2d_23", 3, 0.3);
    assert!(turning.stretch_x > 0. && turning.stretch_x < 1.);
    assert!(at("MG_2d_23", 3, 0.3).opacity > at("MG_2d_23", 0, 0.3).opacity);
    // Left side flips start mirrored.
    assert!(at("MG_2d_42", 0, 0.01).stretch_x < 0.);
    // Page roll-in drops from above; rotate downwards falls below the line.
    assert!(at("MG_2d_43", 0, 0.1).dy < 0.);
    assert!(at("MG_2d_10", 3, 0.5).dy > 0.);
    assert!(at("MG_2d_15", 3, 0.5).dy < 0.);
    // Enlargements grow; the cursor preset types like the typewriter.
    assert!(at("MG_2d_04", 1, 0.3).scale < 1.);
    assert!(at("MG_2d_22", 0, 0.1).scale < at("MG_2d_22", 0, 0.2).scale);
    let typed: Vec<f64> = (0..4)
        .map(|i| at("Char_Cursor_02", i, 0.5).opacity)
        .collect();
    assert_eq!(typed, vec![1., 1., 0., 0.]);
    assert_eq!(at("Type Writer", 3, 0.9).opacity, 1.);
    let fading = at("Random 2", 1, 0.4).opacity;
    assert!(fading > at("Random 2", 2, 0.4).opacity && fading < 1.);
    // Shaking and lightning stay in place while they fade.
    assert!(at("MG_2d_33", 1, 0.5).opacity == 0.5 && at("MG_2d_33", 1, 0.5).dx != 0.);
    assert!(at("MG_2d_07", 0, 0.5).opacity <= 0.5);
}

#[test]
fn block_animators_slide_wipe_and_zoom_the_whole_text() {
    let ids: Vec<_> = supported_ids()
        .filter(|id| animator(id).is_none())
        .collect();
    assert_eq!(ids.len(), 8);
    for id in &ids {
        let animate = block_animator(id).unwrap();
        let settled = animate(1.);
        assert!(
            settled.dx == 0. && settled.dy == 0. && settled.scale == 1. && settled.opacity == 1.,
            "{id} must settle in place"
        );
        assert!(settled.wipe.is_none_or(|wipe| wipe.progress >= 1.));
        let start = animate(0.);
        let hidden = start.opacity == 0.
            || start.wipe.is_some_and(|wipe| wipe.progress == 0.)
            || (start.clip && (start.dx.abs() >= 1. || start.dy.abs() >= 1.));
        assert!(hidden, "{id} must start hidden");
    }
    let state = |id: &str, reveal| block_animator(id).unwrap()(reveal);
    // Left inserts move right into place; down inserts drop from above; ids ignore case.
    assert!(state("0A6EE4AB-01BC-4D82-AA52-03FFA6F708DC", 0.5).dx < 0.);
    assert!(state("13c68e5a-746d-4645-8a84-52cbbb7f113b", 0.5).dx > 0.);
    assert!(state("8C3B822D-8C59-4A7B-AF96-56E280CFB7C0", 0.5).dy < 0.);
    assert!(state("C6163B42-A2C4-45E2-8D5F-347A0CCC2631", 0.5).dy > 0.);
    assert!(state("97D5B991-903E-43bc-9B03-A808F74692D3", 0.5).scale > 1.);
    assert!(is_supported("925C36FB-9EE1-4fca-899F-549D8328F2DC"));
}

fn text_only(id: &str) -> crate::TitleTemplate {
    let mut template = sample_template();
    template.layers.remove(0);
    text_common_first(&mut template).in_anim = Some(TextAnimation {
        id: id.into(),
        duration: 2.,
    });
    template
}

#[test]
fn whole_text_animations_reveal_the_rendered_line() {
    let size = (160, 90);
    let settled = render_frame(&text_only("Push"), 3., size, &NoAssets).unwrap();
    let full = coverage(&settled, size, 0, 160);
    for id in [
        "0A6EE4AB-01BC-4D82-AA52-03FFA6F708DC",
        "667A322D-7351-44fd-AACC-17B0F766DA5F",
        "FD4A4891-4E1C-4e05-B290-8195CC55E8C5",
    ] {
        let template = text_only(id);
        let start = render_frame(&template, 0., size, &NoAssets).unwrap();
        assert_eq!(coverage(&start, size, 0, 160), 0, "{id} starts hidden");
        let half = render_frame(&template, 1., size, &NoAssets).unwrap();
        let (left, right) = (coverage(&half, size, 0, 80), coverage(&half, size, 80, 160));
        assert!(
            left > right,
            "{id} reveals the left side first ({left} vs {right})"
        );
        let done = render_frame(&template, 3., size, &NoAssets).unwrap();
        let shown = coverage(&done, size, 0, 160);
        assert!(shown.abs_diff(full) * 100 < full, "{id} settles as static");
    }
    // A zoom draws the text larger while it fades in.
    let zoom = text_only("97D5B991-903E-43bc-9B03-A808F74692D3");
    let early = render_frame(&zoom, 0.6, size, &NoAssets).unwrap();
    let spread = |frame: &[u8]| {
        (0..160)
            .filter(|x| coverage(frame, size, *x, x + 1) > 0)
            .count()
    };
    assert!(spread(&early) > spread(&settled));
}

#[test]
fn clip_time_holds_the_template_middle() {
    assert_eq!(template_time(4., 4., 1.), 1.);
    assert_eq!(template_time(4., 10., 1.), 1.);
    assert_eq!(template_time(4., 10., 5.), 2.);
    assert_eq!(template_time(4., 10., 9.), 3.);
    assert_eq!(template_time(4., 2., 1.), 2.);
}

#[test]
fn two_layer_template_renders_shape_and_text() {
    let template = sample_template();
    let size = (160, 90);
    let frame = render_frame(&template, 1., size, &NoAssets).unwrap();
    assert_eq!(frame.len(), 160 * 90 * 4);
    // The bar spans the full width through the vertical middle; the corners stay clear.
    let edge = ((45 * 160 + 2) * 4) as usize;
    assert_eq!(&frame[edge..edge + 4], &[255, 0, 0, 255]);
    assert_eq!(alpha_at(&frame, 160, 2, 2), 0);
    // White text is drawn over the bar in the center.
    let white = (60..100)
        .flat_map(|x| (35..55).map(move |y| (x, y)))
        .filter(|(x, y)| frame[((y * 160 + x) * 4) as usize + 1] > 200)
        .count();
    assert!(
        white > 20,
        "headline glyphs should be visible, found {white}"
    );
    // Layers outside their time range are skipped.
    let mut late = template.clone();
    if let crate::TemplateLayer::Shape(shape) = &mut late.layers[0] {
        shape.common = LayerCommon {
            start: 2.,
            ..shape.common.clone()
        };
    }
    let early = render_frame(&late, 1., size, &NoAssets).unwrap();
    assert_eq!(alpha_at(&early, 160, 2, 45), 0);
}

#[test]
fn keyframed_opacity_and_editable_slot_change_the_frame() {
    let mut template = sample_template();
    template.slots[0].text = "WIDER HEADLINE TEXT".into();
    let wide = render_frame(&template, 1., (160, 90), &NoAssets).unwrap();
    let narrow = render_frame(&sample_template(), 1., (160, 90), &NoAssets).unwrap();
    // Only the white text has green; the red bar spans both frames equally.
    let green = |frame: &[u8]| {
        frame
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|px| px[1] > 128)
            .count()
    };
    assert!(green(&wide) > green(&narrow));
    let layer = text_common(&mut template);
    layer.common.keyframes.opacity = vec![
        key(0., 0., Interpolation::Linear),
        key(2., 1., Interpolation::Linear),
    ];
    template.layers.remove(0);
    let hidden = render_frame(&template, 0., (160, 90), &NoAssets).unwrap();
    assert_eq!(coverage(&hidden, (160, 90), 0, 160), 0);
}

#[test]
fn typewriter_layer_draws_only_revealed_characters() {
    let mut template = sample_template();
    template.layers.remove(0);
    let layer = text_common_first(&mut template);
    layer.in_anim = Some(TextAnimation {
        id: "MG_2d_05".into(),
        duration: 2.,
    });
    let size = (160, 90);
    let start = render_frame(&template, 0., size, &NoAssets).unwrap();
    assert_eq!(coverage(&start, size, 0, 160), 0);
    let half = render_frame(&template, 1.05, size, &NoAssets).unwrap();
    let settled = render_frame(&template, 3., size, &NoAssets).unwrap();
    let (left, right) = (coverage(&half, size, 0, 80), coverage(&half, size, 80, 160));
    assert!(left > 0 && right < coverage(&settled, size, 80, 160) / 2);
}

#[test]
fn hollow_text_draws_its_border_without_the_face() {
    let mut template = sample_template();
    template.layers.remove(0);
    let run = &mut text_common_first(&mut template).runs[0];
    run.font_size = 80.;
    run.border = Some(crate::model::TextBorder {
        color: "#ff0000".into(),
        width: 2.,
        opacity: 1.,
        blur: 0.,
        gradient: None,
    });
    let count = |frame: &[u8], wanted: fn(&[u8; 4]) -> bool| {
        frame
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|px| wanted(px))
            .count()
    };
    let white = |px: &[u8; 4]| px[3] > 200 && px[1] > 200;
    let red = |px: &[u8; 4]| px[3] > 200 && px[0] > 200 && px[1] < 60;
    let filled = render_frame(&template, 1., (320, 180), &NoAssets).unwrap();
    text_common_first(&mut template).runs[0].fill_opacity = 0.;
    let hollow = render_frame(&template, 1., (320, 180), &NoAssets).unwrap();
    assert!(count(&filled, white) > 200, "the face is drawn by default");
    assert_eq!(count(&hollow, white), 0, "hollow text has no face");
    assert!(
        count(&hollow, red) > count(&filled, red),
        "the whole border shows"
    );
}

fn big_text() -> crate::TitleTemplate {
    let mut template = sample_template();
    template.layers.remove(0);
    text_common_first(&mut template).runs[0].font_size = 80.;
    template
}

fn first_run(template: &mut crate::TitleTemplate) -> &mut crate::model::TextRun {
    &mut text_common_first(template).runs[0]
}

/// Pixels whose alpha is neither clear nor solid.
fn soft_pixels(frame: &[u8]) -> usize {
    frame
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|px| px[3] > 8 && px[3] < 200)
        .count()
}

#[test]
fn face_and_border_blur_soften_the_text() {
    let size = (320, 180);
    let mut template = big_text();
    let sharp = render_frame(&template, 1., size, &NoAssets).unwrap();
    first_run(&mut template).blur = 6.;
    let blurred = render_frame(&template, 1., size, &NoAssets).unwrap();
    assert!(soft_pixels(&blurred) > soft_pixels(&sharp) * 2);
    let mut bordered = big_text();
    let run = first_run(&mut bordered);
    run.fill_opacity = 0.;
    run.border = Some(crate::model::TextBorder {
        color: "#ff0000".into(),
        width: 2.,
        opacity: 1.,
        blur: 0.,
        gradient: None,
    });
    let crisp = render_frame(&bordered, 1., size, &NoAssets).unwrap();
    first_run(&mut bordered).border.as_mut().unwrap().blur = 6.;
    let glowing = render_frame(&bordered, 1., size, &NoAssets).unwrap();
    assert!(soft_pixels(&glowing) > soft_pixels(&crisp) * 2);
}

#[test]
fn border_gradient_replaces_the_border_color() {
    let mut template = big_text();
    let run = first_run(&mut template);
    run.fill_opacity = 0.;
    run.border = Some(crate::model::TextBorder {
        color: "#ff0000".into(),
        width: 3.,
        opacity: 1.,
        blur: 0.,
        gradient: Some(crate::model::Gradient {
            angle: 0.,
            stops: vec![
                crate::model::GradientStop {
                    offset: 0.,
                    color: "#00ff00".into(),
                },
                crate::model::GradientStop {
                    offset: 1.,
                    color: "#0000ff".into(),
                },
            ],
        }),
    });
    let frame = render_frame(&template, 1., (320, 180), &NoAssets).unwrap();
    let solid = |px: &&[u8; 4]| px[3] > 200;
    let pixels: Vec<_> = frame.as_chunks::<4>().0.iter().filter(solid).collect();
    assert!(pixels.len() > 100);
    assert!(pixels.iter().all(|px| px[0] < 40), "no red border color");
    assert!(pixels.iter().any(|px| px[1] > 150) && pixels.iter().any(|px| px[2] > 150));
}

#[test]
fn texture_images_fill_the_face_when_installed() {
    let dir = std::env::temp_dir().join(format!("shrapwill-texture-{}", crate::model::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut image = resvg::tiny_skia::Pixmap::new(4, 4).unwrap();
    image.fill(resvg::tiny_skia::Color::from_rgba8(0, 0, 255, 255));
    let sha = "5".repeat(64);
    image.save_png(dir.join(format!("{sha}.png"))).unwrap();
    let mut template = big_text();
    for fill in [
        crate::model::TextureFill::Stretch,
        crate::model::TextureFill::Tile,
    ] {
        first_run(&mut template).texture = Some(crate::model::TextTexture {
            image: BlobRef {
                sha256: sha.clone(),
                ext: "png".into(),
            },
            fill,
            width: 4,
            height: 4,
        });
        let assets = DirAssets(dir.clone(), PathBuf::from("ffmpeg"));
        let frame = render_frame(&template, 1., (320, 180), &assets).unwrap();
        let blue = frame
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|px| px[3] > 200 && px[2] > 200 && px[0] < 40)
            .count();
        assert!(blue > 200, "{fill:?} texture shows ({blue})");
    }
    assert_eq!(template.blobs().len(), 1, "the texture is a template blob");
    // Without the image installed the face keeps its color.
    let fallback = render_frame(&template, 1., (320, 180), &NoAssets).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
    assert!(fallback
        .as_chunks::<4>()
        .0
        .iter()
        .any(|px| px[3] > 200 && px[0] > 200 && px[2] > 200));
}

#[test]
fn fill_opacity_defaults_for_saved_templates() {
    let template = serde_json::to_value(sample_template()).unwrap();
    let mut run = template["layers"][1]["runs"][0].clone();
    assert!(
        run.get("fillOpacity").is_none(),
        "the default is not written"
    );
    run["fillOpacity"] = 0.into();
    let hollow: crate::model::TextRun = serde_json::from_value(run.clone()).unwrap();
    assert_eq!(hollow.fill_opacity, 0.);
    run.as_object_mut().unwrap().remove("fillOpacity");
    let saved: crate::model::TextRun = serde_json::from_value(run).unwrap();
    assert_eq!(saved.fill_opacity, 1.);
}

fn text_common_first(template: &mut crate::TitleTemplate) -> &mut crate::model::TextLayer {
    match &mut template.layers[0] {
        crate::TemplateLayer::Text(text) => text,
        _ => unreachable!("first layer is text"),
    }
}

#[test]
fn support_reports_missing_content_and_unknown_animators() {
    let mut template = sample_template();
    text_common(&mut template).out_anim = Some(TextAnimation {
        id: "MG_2d_99".into(),
        duration: 1.,
    });
    template.fonts.push(crate::model::TemplateFont {
        family: "Pack Sans".into(),
        style: String::new(),
        weight: 400,
        sha256: "a".repeat(64),
        ext: "ttf".into(),
    });
    let report = support(&template, &NoAssets);
    assert!(!report.available());
    assert_eq!(
        report.missing_blobs,
        vec![BlobRef {
            sha256: "a".repeat(64),
            ext: "ttf".into()
        }]
    );
    assert_eq!(report.unsupported_animations, vec!["MG_2d_99".to_string()]);
    // Unknown animators fall back to static text instead of failing the frame.
    assert!(render_frame(&template, 3.5, (64, 36), &NoAssets).is_ok());
}

#[test]
fn template_blobs_resolve_through_the_content_pack() {
    use crate::content_pack::ContentPack;
    use sha2::{Digest, Sha256};
    let root = std::env::temp_dir().join(format!("shrapwill-template-pack-{}", crate::model::id()));
    let bytes = b"font bytes";
    let sha: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let folder = root.join("content").join(&sha[..2]);
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join(format!("{sha}.ttf")), bytes).unwrap();
    let pack = std::sync::Arc::new(ContentPack::open(&root).unwrap());
    let assets = PackAssets::new(Some(pack.clone()), None);
    assert!(assets.blob(&sha, "ttf").is_some());
    assert_eq!(
        TemplateAssets::blob(&*pack, &sha, "ttf"),
        assets.blob(&sha, "ttf")
    );
    assert!(assets.blob("../evil", "ttf").is_none());
    assert!(assets.blob(&"0".repeat(64), "ttf").is_none());
    // Without an installed pack every blob is reported missing instead of failing.
    let missing = PackAssets::new(None, None);
    assert!(missing.blob(&sha, "ttf").is_none());
    let mut template = sample_template();
    template.fonts = vec![crate::model::TemplateFont {
        family: "Pack Sans".into(),
        style: String::new(),
        weight: 400,
        sha256: sha.clone(),
        ext: "ttf".into(),
    }];
    assert!(support(&template, &assets).missing_blobs.is_empty());
    assert_eq!(support(&template, &missing).missing_blobs.len(), 1);
    let _ = std::fs::remove_dir_all(root);
}

/// FFmpeg from the delivered app or `SHRAPWILL_TEST_FFMPEG`; media tests skip without it.
fn test_ffmpeg() -> Option<PathBuf> {
    let configured = std::env::var_os("SHRAPWILL_TEST_FFMPEG").map(PathBuf::from);
    let delivered = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
    configured
        .into_iter()
        .chain([delivered])
        .find(|path| path.is_file())
}

struct DirAssets(PathBuf, PathBuf);
impl TemplateAssets for DirAssets {
    fn blob(&self, sha256: &str, ext: &str) -> Option<PathBuf> {
        Some(self.0.join(format!("{sha256}.{ext}"))).filter(|p| p.is_file())
    }
    fn ffmpeg(&self) -> Option<PathBuf> {
        Some(self.1.clone())
    }
}

/// Encodes ten frames of a lavfi source; `codec` is extra output options such as an encoder.
fn lavfi(ffmpeg: &Path, source: &str, file: &Path, codec: &[&str]) {
    let mut args = crate::media::strings(&["-v", "error", "-y", "-f", "lavfi", "-i", source]);
    args.extend(crate::media::strings(&["-frames:v", "10"]));
    args.extend(crate::media::strings(codec));
    args.push(file.to_string_lossy().into_owned());
    crate::media::capture(ffmpeg, &args, &Default::default(), 1024).unwrap();
}

/// A 64x36 template with one media layer showing `video` through the optional `alpha` matte.
fn media_template(video: BlobRef, alpha: Option<BlobRef>) -> crate::TitleTemplate {
    let mut template = sample_template();
    template.canvas = crate::model::TemplateCanvas {
        width: 64,
        height: 36,
        fps: 25.,
    };
    template.layers = vec![crate::TemplateLayer::Media(crate::model::MediaLayer {
        common: LayerCommon {
            start: 0.,
            end: 4.,
            ..Default::default()
        },
        video,
        alpha,
        width: 64,
        height: 36,
        source_in: 0.,
        r#loop: false,
        source_duration: 0.4,
    })];
    template
}

fn mp4(sha256: String) -> BlobRef {
    BlobRef {
        sha256,
        ext: "mp4".into(),
    }
}

#[test]
fn media_layer_uses_gray_and_green_mattes_as_alpha() {
    let Some(ffmpeg) = test_ffmpeg() else {
        eprintln!("skipping media layer test: no FFmpeg available");
        return;
    };
    let dir = std::env::temp_dir().join(format!("shrapwill-template-{}", crate::model::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let yuv = ["-pix_fmt", "yuv420p"];
    let color = "1".repeat(64);
    let source = "color=c=0x00ff00:s=64x36:r=25";
    lavfi(&ffmpeg, source, &dir.join(format!("{color}.mp4")), &yuv);
    // Left half lit (opaque), right half black (transparent), as gray and as pure green.
    for (matte, lit) in [("2".repeat(64), "white"), ("3".repeat(64), "0x00ff00")] {
        let source = format!("color=c=black:s=64x36:r=25,drawbox=x=0:y=0:w=32:h=36:c={lit}:t=fill");
        lavfi(&ffmpeg, &source, &dir.join(format!("{matte}.mp4")), &yuv);
        let template = media_template(mp4(color.clone()), Some(mp4(matte)));
        let assets = DirAssets(dir.clone(), ffmpeg.clone());
        let frame = render_frame(&template, 0.1, (64, 36), &assets).unwrap();
        assert!(alpha_at(&frame, 64, 8, 18) > 240, "{lit} matte is opaque");
        assert!(
            frame[((18 * 64 + 8) * 4 + 1) as usize] > 200,
            "green survives the matte"
        );
        assert!(alpha_at(&frame, 64, 56, 18) < 15);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn media_layer_decodes_vp8_webm_with_alpha() {
    let Some(ffmpeg) = test_ffmpeg() else {
        eprintln!("skipping VP8 media test: no FFmpeg available");
        return;
    };
    let dir = std::env::temp_dir().join(format!("shrapwill-template-{}", crate::model::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let video = BlobRef {
        sha256: "4".repeat(64),
        ext: "webm".into(),
    };
    // Opaque red on the left half, fully transparent on the right half.
    let source = "color=c=red:s=64x36:r=25,format=rgba,geq=r=255:g=0:b=0:a='if(lt(X,32),255,0)'";
    let vp8 = [
        "-c:v",
        "libvpx",
        "-pix_fmt",
        "yuva420p",
        "-auto-alt-ref",
        "0",
    ];
    lavfi(&ffmpeg, source, &dir.join("4".repeat(64) + ".webm"), &vp8);
    let template = media_template(video, None);
    let frame = render_frame(&template, 0.1, (64, 36), &DirAssets(dir.clone(), ffmpeg));
    let _ = std::fs::remove_dir_all(&dir);
    let frame = frame.expect("VP8 WebM decodes");
    assert!(alpha_at(&frame, 64, 8, 18) > 240);
    assert!(frame[((18 * 64 + 8) * 4) as usize] > 200, "red is drawn");
    assert!(alpha_at(&frame, 64, 56, 18) < 15, "the alpha plane is kept");
}

fn templated_project() -> crate::Project {
    let mut template = sample_template();
    text_common(&mut template).in_anim = Some(TextAnimation {
        id: "MG_2d_05".into(),
        duration: 1.,
    });
    let mut project = crate::Project {
        width: 128,
        height: 72,
        ..Default::default()
    };
    project.tracks[0].clips.push(crate::Clip {
        id: crate::model::id(),
        media_id: None,
        name: "Layered".into(),
        start: 0,
        duration: 45,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props: crate::Properties::default(),
        title: Some(crate::Title {
            text: "HELLO".into(),
            style: "plain".into(),
            font_size: 72.,
            color: "#ffffff".into(),
            image_path: None,
            template: Some(Box::new(template)),
            format: Default::default(),
            caption: None,
        }),
        transition: None,
    });
    project
}

/// Resolves every blob to one file, standing in for a pack installed after the first poster.
struct AnyBlob(PathBuf);
impl TemplateAssets for AnyBlob {
    fn blob(&self, _: &str, _: &str) -> Option<PathBuf> {
        Some(self.0.clone())
    }
}

#[test]
fn posters_and_preview_frames_refresh_when_content_is_installed() {
    let dir = std::env::temp_dir().join(format!("shrapwill-poster-{}", crate::model::id()));
    let mut project = templated_project();
    let title = |p: &crate::Project| p.tracks[0].clips[0].title.clone().unwrap();
    let mut template = title(&project).template.unwrap();
    template.fonts = vec![crate::model::TemplateFont {
        family: "Pack Sans".into(),
        style: String::new(),
        weight: 400,
        sha256: "d".repeat(64),
        ext: "ttf".into(),
    }];
    project.tracks[0].clips[0].title.as_mut().unwrap().template = Some(template.clone());
    crate::render::prepare_titles_with(&mut project, &dir, &NoAssets).unwrap();
    let missing = title(&project).image_path.unwrap();
    crate::render::prepare_titles_with(&mut project, &dir, &NoAssets).unwrap();
    assert_eq!(
        title(&project).image_path.unwrap(),
        missing,
        "stable while unchanged"
    );
    let installed = AnyBlob(dir.join("not-a-font.ttf"));
    crate::render::prepare_titles_with(&mut project, &dir, &installed).unwrap();
    assert_ne!(title(&project).image_path.unwrap(), missing);
    let frame = |assets: &dyn TemplateAssets| {
        let request = PreviewFrame {
            template: &template,
            time: 1.,
            size: (64, 36),
            cache: &dir.join("frames"),
        };
        preview_frame(&request, assets).unwrap()
    };
    assert_ne!(frame(&NoAssets), frame(&installed));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn export_streams_layered_title_frames() {
    let Some(ffmpeg) = test_ffmpeg() else {
        eprintln!("skipping layered title export test: no FFmpeg available");
        return;
    };
    let dir =
        std::env::temp_dir().join(format!("shrapwill-template-export-{}", crate::model::id()));
    let mut project = templated_project();
    crate::render::prepare_titles_with(&mut project, &dir, &NoAssets).unwrap();
    let poster = project.tracks[0].clips[0]
        .title
        .as_ref()
        .unwrap()
        .image_path
        .clone()
        .unwrap();
    assert!(Path::new(&poster).is_file(), "poster still is prepared");
    let settings = crate::media::ExportSettings {
        width: 128,
        height: 72,
        quality: "draft".into(),
        encoder: "software".into(),
        ..Default::default()
    };
    let output = dir.join("layered.mp4");
    let cancel = Default::default();
    crate::render::export(
        &ffmpeg,
        &project,
        &settings,
        &output,
        &dir,
        &cancel,
        &|_| {},
    )
    .unwrap();
    // The typewriter has revealed nothing at the first frame and everything by one second.
    let frame_at = |seconds: &str| {
        let args = crate::media::strings(&[
            "-v",
            "error",
            "-ss",
            seconds,
            "-i",
            &output.to_string_lossy(),
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ]);
        crate::media::capture(&ffmpeg, &args, &Default::default(), 128 * 72 * 3).unwrap()
    };
    let bright = |frame: &[u8]| {
        frame
            .as_chunks::<3>()
            .0
            .iter()
            .filter(|px| px[1] > 150)
            .count()
    };
    let (start, settled) = (frame_at("0"), frame_at("1.2"));
    let _ = std::fs::remove_dir_all(&dir);
    let bar = ((36 * 128 + 4) * 3) as usize;
    assert!(
        settled[bar] > 180 && settled[bar + 1] < 80,
        "the red bar is exported"
    );
    assert!(
        bright(&settled) > bright(&start) + 20,
        "the headline types on over time"
    );
}
