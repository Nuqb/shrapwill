//! Bounded on-disk cache of single layered-title frames for interactive preview.
use super::{support, MediaSettings, TemplateAssets, TemplateRenderer};
use crate::TitleTemplate;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

/// Frames kept before the oldest are removed; roughly ten seconds at 25 fps.
const MAX_FRAMES: usize = 256;
const KEEP_FRAMES: usize = 192;

pub struct PreviewFrame<'a> {
    pub template: &'a TitleTemplate,
    /// Template time in seconds.
    pub time: f64,
    pub size: (u32, u32),
    pub cache: &'a Path,
}

/// Frames are keyed by what is installed as well as by the template, so a frame drawn while
/// content was missing is replaced once the content pack provides it.
fn frame_path(request: &PreviewFrame<'_>, assets: &dyn TemplateAssets) -> PathBuf {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    "layered-title-frame-2".hash(&mut hash);
    support(request.template, assets)
        .missing_blobs
        .hash(&mut hash);
    assets.ffmpeg().is_some().hash(&mut hash);
    serde_json::to_string(request.template)
        .unwrap_or_default()
        .hash(&mut hash);
    request.size.hash(&mut hash);
    request.time.to_bits().hash(&mut hash);
    request.cache.join(format!("{:016x}.png", hash.finish()))
}

/// PNG of one frame, rendered on first request and then served from the cache.
pub fn preview_frame(
    request: &PreviewFrame<'_>,
    assets: &dyn TemplateAssets,
) -> Result<PathBuf, String> {
    let path = frame_path(request, assets);
    if path.is_file() {
        return Ok(path);
    }
    fs::create_dir_all(request.cache).map_err(|e| e.to_string())?;
    let media = assets.ffmpeg().map(|ffmpeg| MediaSettings {
        ffmpeg,
        cancel: Default::default(),
        window_frames: 1,
    });
    let mut renderer = TemplateRenderer::new(request.template, assets, media);
    let frame = renderer.render(request.time, request.size)?;
    let partial = path.with_extension("partial");
    frame.save_png(&partial).map_err(|e| e.to_string())?;
    crate::model::replace_file(&partial, &path)?;
    evict(request.cache);
    Ok(path)
}

pub(super) fn evict(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut frames: Vec<_> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "png"))
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    if frames.len() <= MAX_FRAMES {
        return;
    }
    frames.sort();
    for (_, path) in frames.iter().take(frames.len() - KEEP_FRAMES) {
        let _ = fs::remove_file(path);
    }
}
