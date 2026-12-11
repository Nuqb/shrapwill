//! Export check for split-screen cells: frame-anchored masks over real media.
use cutline_core::{media, render, ClipMask, Edit, Editor, MaskKey, Project, TemplateTrack};
use std::{
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc},
};

fn run(ffmpeg: &Path, args: &[&str]) -> Vec<u8> {
    let cancel = Arc::new(AtomicBool::new(false));
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    media::capture(ffmpeg, &args, &cancel, 64 * 1024 * 1024).unwrap()
}

fn solid(ffmpeg: &Path, folder: &Path, name: &str, color: &str) -> PathBuf {
    let file = folder.join(format!("{name}.png"));
    let source = format!("color=c={color}:s=160x90");
    run(
        ffmpeg,
        &[
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            &source,
            "-frames:v",
            "1",
            &file.to_string_lossy(),
        ],
    );
    file
}

fn rectangle(left: f64, right: f64) -> Vec<Vec<[f64; 2]>> {
    vec![vec![[left, 0.], [right, 0.], [right, 1.], [left, 1.]]]
}

fn cell(media: &str, keys: Vec<MaskKey>) -> TemplateTrack {
    // Built from JSON, as the library stores template clips.
    serde_json::from_value(serde_json::json!({
        "kind": "video",
        "clips": [{ "start": 0., "duration": 2., "media": media, "mask": ClipMask { keys } }],
    }))
    .unwrap()
}

/// RGB of one pixel of the frame at `seconds`.
fn pixel(ffmpeg: &Path, video: &Path, seconds: f64, (x, y): (u32, u32)) -> [u8; 3] {
    let filter = format!("format=rgb24,crop=2:2:{x}:{y}");
    let raw = run(
        ffmpeg,
        &[
            "-v",
            "error",
            "-ss",
            &seconds.to_string(),
            "-i",
            &video.to_string_lossy(),
            "-frames:v",
            "1",
            "-vf",
            &filter,
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ],
    );
    [raw[0], raw[1], raw[2]]
}

fn near(actual: [u8; 3], expected: [u8; 3]) -> bool {
    actual
        .iter()
        .zip(expected)
        .all(|(a, e)| (i32::from(*a) - i32::from(e)).abs() <= 24)
}

#[test]
fn masked_cells_export_inside_their_regions() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App");
    let (ffmpeg, ffprobe) = (root.join("ffmpeg.exe"), root.join("ffprobe.exe"));
    assert!(
        ffmpeg.is_file() && ffprobe.is_file(),
        "Bundled media tools are required"
    );
    let folder = std::env::temp_dir().join(format!("shrapwill-split-{}", cutline_core::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let cancel = Arc::new(AtomicBool::new(false));
    let red = media::probe(&ffprobe, &solid(&ffmpeg, &folder, "red", "red"), &cancel).unwrap();
    let blue = media::probe(&ffprobe, &solid(&ffmpeg, &folder, "blue", "blue"), &cancel).unwrap();
    let project = Project {
        width: 320,
        height: 180,
        ..Default::default()
    };
    let mut editor = Editor::new(project);
    // Red fills the left half; blue slides in from the right edge over the first second.
    let slide = vec![
        MaskKey {
            at: 0.,
            opacity: 1.,
            paths: rectangle(1., 1.5),
        },
        MaskKey {
            at: 1.,
            opacity: 1.,
            paths: rectangle(0.5, 1.),
        },
    ];
    editor
        .apply(Edit::InsertTemplate {
            name: "Split".into(),
            start: 0,
            assets: vec![red.clone(), blue.clone()],
            layers: vec![
                cell(
                    &red.id,
                    vec![MaskKey {
                        at: 0.,
                        opacity: 1.,
                        paths: rectangle(0., 0.5),
                    }],
                ),
                cell(&blue.id, slide),
            ],
        })
        .unwrap();
    let blue_cell = editor
        .project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.media_id.as_deref() == Some(blue.id.as_str()))
        .unwrap();
    // The cell is centered on its visible bounds (the right half) and covers it.
    assert!((blue_cell.props.x - 80.).abs() < 1e-6);
    assert!(blue_cell.props.scale >= 0.5 - 1e-9);
    let settings = media::ExportSettings {
        width: 320,
        height: 180,
        quality: "draft".into(),
        encoder: "software".into(),
        ..Default::default()
    };
    let output = folder.join("split.mp4");
    render::export(
        &ffmpeg,
        &editor.project,
        &settings,
        &output,
        &folder,
        &cancel,
        &|_| {},
    )
    .unwrap();
    let (left, right) = ((60, 90), (260, 90));
    assert!(
        near(pixel(&ffmpeg, &output, 0.1, left), [255, 0, 0]),
        "left cell"
    );
    assert!(
        near(pixel(&ffmpeg, &output, 0.1, right), [0, 0, 0]),
        "blue has not arrived"
    );
    assert!(
        near(pixel(&ffmpeg, &output, 1.5, right), [0, 0, 255]),
        "blue cell"
    );
    assert!(
        near(pixel(&ffmpeg, &output, 1.5, left), [255, 0, 0]),
        "left cell remains"
    );
    let _ = std::fs::remove_dir_all(folder);
}

/// Inserts bundled layouts (`templates/`) and exports them; frames are written beside
/// the export for inspection. Run with `--ignored` when `App/ffmpeg.exe` is present.
#[test]
#[ignore]
fn installed_split_screen_layouts_export() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App");
    let library = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../templates");
    let (ffmpeg, ffprobe) = (root.join("ffmpeg.exe"), root.join("ffprobe.exe"));
    let cancel = Arc::new(AtomicBool::new(false));
    let folder = std::env::temp_dir().join("shrapwill-split-layouts");
    std::fs::create_dir_all(&folder).unwrap();
    for id in ["split_5_Split_Screen_10_sv", "split_5_Split_Screen_18_hs"] {
        let file: serde_json::Value = serde_json::from_slice(
            &std::fs::read(library.join("layouts").join(format!("{id}.json"))).unwrap(),
        )
        .unwrap();
        let variant = &file["variants"][0];
        let mut assets = vec![];
        let mut keys = std::collections::HashMap::new();
        for item in file["media"].as_array().unwrap() {
            let path = library.join(item["file"].as_str().unwrap());
            let asset = media::probe(&ffprobe, &path, &cancel).unwrap();
            keys.insert(item["key"].as_str().unwrap().to_string(), asset.id.clone());
            assets.push(asset);
        }
        let mut layers: Vec<TemplateTrack> =
            serde_json::from_value(variant["layers"].clone()).unwrap();
        for clip in layers.iter_mut().flat_map(|l| &mut l.clips) {
            clip.media = clip.media.take().and_then(|k| keys.get(&k).cloned());
        }
        let mut editor = Editor::new(Project {
            width: 640,
            height: 360,
            ..Default::default()
        });
        editor
            .apply(Edit::InsertTemplate {
                name: id.into(),
                start: 0,
                assets,
                layers,
            })
            .unwrap();
        let settings = media::ExportSettings {
            width: 640,
            height: 360,
            quality: "draft".into(),
            encoder: "software".into(),
            ..Default::default()
        };
        let output = folder.join(format!("{id}.mp4"));
        render::export(
            &ffmpeg,
            &editor.project,
            &settings,
            &output,
            &folder,
            &cancel,
            &|_| {},
        )
        .unwrap();
        for seconds in [0.3, 2.5] {
            let frame = folder.join(format!("{id}-{seconds}.png"));
            run(
                &ffmpeg,
                &[
                    "-v",
                    "error",
                    "-y",
                    "-ss",
                    &seconds.to_string(),
                    "-i",
                    &output.to_string_lossy(),
                    "-frames:v",
                    "1",
                    &frame.to_string_lossy(),
                ],
            );
        }
    }
}
