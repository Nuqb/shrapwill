use cutline_core::{media, render, *};
use std::{
    fs,
    path::PathBuf,
    sync::{atomic::AtomicBool, Arc},
};

fn main() -> Result<(), String> {
    let directory = PathBuf::from(
        std::env::args()
            .nth(1)
            .unwrap_or("../QA/ported-literal".into()),
    );
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let directory = media::clean_path(&fs::canonicalize(directory).map_err(|e| e.to_string())?);
    let kind = std::env::args()
        .nth(2)
        .unwrap_or("fx_color_glitch_3be6fbfd".into());
    let dimension = |index, fallback| {
        std::env::args().nth(index).map_or(Ok(fallback), |value| {
            value.parse::<u32>().map_err(|error| error.to_string())
        })
    };
    let mut project = Project {
        width: dimension(3, 320)?,
        height: dimension(4, 180)?,
        ..Default::default()
    };
    let properties = Properties::default();
    let mut transition_kind = Some(kind.clone());
    if kind.starts_with("fx_") {
        let entries: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/features/preview/ported/effects-manifest.json"
        ))
        .unwrap();
        let entry = entries
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["kind"] == kind)
            .ok_or("Unknown original preset")?;
        let _ = entry;
        transition_kind = None;
    }
    let plan = render::preset_demo(
        &project,
        &directory,
        render::DemoOptions {
            sample_index: 0,
            properties,
            transition_kind,
        },
    )?;
    for rc in plan.clips {
        project.assets.push(MediaAsset {
            id: rc.clip.media_id.clone().unwrap(),
            path: rc.source.clone(),
            name: rc.clip.name.clone(),
            kind: "image".into(),
            duration: 5.,
            width: rc.width,
            height: rc.height,
            has_audio: false,
            preview_path: Some(rc.source),
            thumbnail_path: None,
            waveform: Default::default(),
            missing: false,
            alpha_codec: None,
            analysis: Default::default(),
        });
        project.tracks[0].clips.push(rc.clip);
    }
    // Optional real footage replaces the demo picture (argument 5).
    if let Some(video) = std::env::args().nth(5) {
        let ffprobe = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../src-tauri/binaries/ffprobe-x86_64-pc-windows-msvc.exe");
        let asset = media::probe(
            &ffprobe,
            std::path::Path::new(&video),
            &Arc::new(AtomicBool::new(false)),
        )?;
        let clip = &mut project.tracks[0].clips[0];
        clip.media_id = Some(asset.id.clone());
        clip.duration = project.fps.frames(asset.duration.min(3.));
        project.assets.push(asset);
    }
    // Optional transparent sticker above the picture (argument 6).
    if let Some(sticker) = std::env::args().nth(6) {
        let ffprobe = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../src-tauri/binaries/ffprobe-x86_64-pc-windows-msvc.exe");
        let asset = media::probe(
            &ffprobe,
            std::path::Path::new(&sticker),
            &Arc::new(AtomicBool::new(false)),
        )?;
        let mut clip = project.tracks[0].clips[0].clone();
        clip.id = id();
        clip.media_id = Some(asset.id.clone());
        clip.duration = project.fps.frames(asset.duration);
        project.assets.push(asset);
        project.tracks.insert(
            0,
            Track {
                text_default: None,
                id: id(),
                name: "Sticker".into(),
                kind: "video".into(),
                locked: false,
                muted: false,
                visible: true,
                clips: vec![clip],
            },
        );
    }
    // Effect layer above the picture.
    let duration = project.tracks[0].clips[0].duration;
    let mut editor = Editor::new(project);
    editor.apply(Edit::AddEffectLayer {
        effect: kind.clone(),
        name: "Effect".into(),
        track_id: String::new(),
        start: 0,
    })?;
    let mut project = editor.project;
    if std::env::var_os("FX_MATCH").is_some() {
        project.tracks[0].clips[0].duration = duration;
    }
    let ffmpeg = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe");
    let settings = media::ExportSettings {
        width: project.width,
        height: project.height,
        quality: "high".into(),
        encoder: "software".into(),
        ..Default::default()
    };
    render::export(
        &ffmpeg,
        &project,
        &settings,
        &directory.join(format!("{kind}.mp4")),
        &directory,
        &Arc::new(AtomicBool::new(false)),
        &|_| {},
    )?;
    fs::write(
        directory.join(format!("{kind}.cutline")),
        serde_json::to_vec_pretty(&project).unwrap(),
    )
    .map_err(|e| e.to_string())?;
    println!("Exported effect layer {kind}");
    Ok(())
}
