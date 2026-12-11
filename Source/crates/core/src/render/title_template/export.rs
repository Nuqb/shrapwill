//! Streams rendered layered-title frames into lossless intermediates for export intervals.
use super::{
    clip_frame::{has_text_motion, ClipRenderer},
    straight_rgba, MediaSettings, PackAssets,
};
use crate::media::{self, Cancel};
use crate::render::ported_export::Request;
use crate::{Clip, Project, TitleTemplate};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::Ordering;

/// Half-second slices bound each intermediate and the decoded media windows.
pub(in crate::render) fn add_boundaries(points: &mut Vec<i64>, clip: &Clip, project: &Project) {
    if template(clip).is_none() && !has_text_motion(clip) {
        return;
    }
    let step = project.fps.frames(0.5).max(1);
    let end = clip.start + clip.duration;
    let mut frame = clip.start + step;
    while frame < end {
        points.push(frame);
        frame += step;
    }
}

fn template(clip: &Clip) -> Option<&TitleTemplate> {
    clip.title.as_ref()?.template.as_deref()
}

/// Renders every active layered title for this interval; returns `(layer index, file)` pairs
/// that replace the title's still image as the layer source.
pub(in crate::render) fn prepare(request: &Request<'_>) -> Result<Vec<(usize, PathBuf)>, String> {
    let assets = PackAssets::active(Some(request.ffmpeg.to_path_buf()));
    let mut result = vec![];
    for (index, rc) in request.active.iter().enumerate() {
        let template = template(&rc.clip);
        if template.is_none() && !has_text_motion(&rc.clip) {
            continue;
        }
        if rc.kind != "video" {
            continue;
        }
        let missing = template
            .map(|t| super::support(t, &assets).missing_blobs)
            .unwrap_or_default();
        if !missing.is_empty() {
            return Err(format!(
                "\"{}\" needs title content that is not installed. Install the content pack or remove the title before exporting.",
                rc.clip.name
            ));
        }
        let file = request
            .directory
            .join(format!("title-template-{index}.mkv"));
        let job = TitleJob {
            request,
            clip: &rc.clip,
            assets: &assets,
        };
        stream(&job, &file)?;
        result.push((index, file));
    }
    Ok(result)
}

struct TitleJob<'a> {
    request: &'a Request<'a>,
    clip: &'a Clip,
    assets: &'a PackAssets,
}

fn encoder_args(request: &Request<'_>, file: &Path) -> Vec<String> {
    let (w, h) = request.size;
    let fps = &request.project.fps;
    media::strings(&[
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        &format!("{w}x{h}"),
        "-r",
        &format!("{}/{}", fps.num, fps.den),
        "-i",
        "pipe:0",
        "-an",
        "-c:v",
        "ffv1",
        "-level",
        "3",
        "-threads",
        "2",
        "-pix_fmt",
        "bgra",
        &file.to_string_lossy(),
    ])
}

fn stream(job: &TitleJob<'_>, file: &Path) -> Result<(), String> {
    let request = job.request;
    let mut child = media::command(request.ffmpeg)
        .args(encoder_args(request, file))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Cannot start media tool: {e}"))?;
    let mut stderr = child.stderr.take().expect("piped stderr");
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = (&mut stderr).take(65536).read_to_string(&mut text);
        text
    });
    let written = write_frames(job, child.stdin.take().expect("piped stdin"));
    if written.is_err() {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let stderr = errors.join().unwrap_or_default();
    written?;
    if !status.success() {
        return Err(format!("Title rendering failed: {}", stderr.trim()));
    }
    Ok(())
}

fn write_frames(job: &TitleJob<'_>, mut stdin: std::process::ChildStdin) -> Result<(), String> {
    let request = job.request;
    let fps = &request.project.fps;
    let media = MediaSettings {
        ffmpeg: request.ffmpeg.to_path_buf(),
        cancel: Cancel::clone(request.cancel),
        window_frames: (request.end - request.start).max(1) as usize,
    };
    let mut renderer = ClipRenderer::new(job.clip, fps.fps(), job.assets, Some(media));
    for frame in request.start..request.end {
        if request.cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
        let pixels = straight_rgba(&renderer.frame(frame - job.clip.start, request.size)?);
        stdin
            .write_all(&pixels)
            .map_err(|e| format!("Title rendering stopped: {e}"))?;
    }
    Ok(())
}
