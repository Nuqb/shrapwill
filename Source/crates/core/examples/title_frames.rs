//! Renders frames of layered title templates to PNG files for import verification.
//!
//! Usage: `cargo run -p cutline-core --example title_frames -- <jobs.json>` where the job file is
//! `{"root": "<content pack>", "ffmpeg": "<ffmpeg.exe or null>", "jobs": [{"template": {...},
//! "width": 480, "height": 270, "frames": [{"time": 1.5, "out": "<file.png>"}]}]}`.
//! A job that fails is reported on stderr and the remaining jobs still render.
use cutline_core::content_pack::ContentPack;
use cutline_core::render::title_template::{
    MediaSettings, PackAssets, TemplateAssets, TemplateRenderer,
};
use cutline_core::TitleTemplate;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Deserialize)]
struct Frame {
    time: f64,
    out: PathBuf,
}

#[derive(Deserialize)]
struct Job {
    template: TitleTemplate,
    width: u32,
    height: u32,
    frames: Vec<Frame>,
}

#[derive(Deserialize)]
struct Jobs {
    root: PathBuf,
    ffmpeg: Option<PathBuf>,
    jobs: Vec<Job>,
}

fn render_job(job: &Job, assets: &PackAssets) -> Result<(), String> {
    let media = assets.ffmpeg().map(|ffmpeg| MediaSettings {
        ffmpeg,
        cancel: Default::default(),
        window_frames: 1,
    });
    let mut renderer = TemplateRenderer::new(&job.template, assets, media);
    for frame in &job.frames {
        let pixmap = renderer.render(frame.time, (job.width, job.height))?;
        pixmap.save_png(&frame.out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() -> Result<(), String> {
    let path = std::env::args().nth(1).ok_or("Pass a job file.")?;
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let jobs: Jobs = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let pack = ContentPack::open(jobs.root)?;
    let assets = PackAssets::new(Some(Arc::new(pack)), jobs.ffmpeg);
    let mut failed = 0;
    for (index, job) in jobs.jobs.iter().enumerate() {
        if let Err(error) = render_job(job, &assets) {
            failed += 1;
            eprintln!("job {index}: {error}");
        }
    }
    println!(
        "rendered {} jobs, {failed} failed",
        jobs.jobs.len() - failed
    );
    Ok(())
}
