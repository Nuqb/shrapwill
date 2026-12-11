use super::*;
pub fn cache_key(asset: &MediaAsset, quality: u32) -> String {
    let mut h = DefaultHasher::new();
    asset.path.hash(&mut h);
    quality.hash(&mut h);
    "cutline-cache-v3".hash(&mut h);
    if let Ok(m) = fs::metadata(&asset.path) {
        m.len().hash(&mut h);
        m.modified().ok().hash(&mut h)
    }
    format!("{:016x}", h.finish())
}
/// Holds the cache entry's lock while `body` fills it.
fn with_entry<T>(
    cache: &Path,
    a: &MediaAsset,
    quality: u32,
    cancel: &Cancel,
    body: impl FnOnce(&Path) -> Result<T, String>,
) -> Result<T, String> {
    with_cache_dir(cache, cache.join(cache_key(a, quality)), cancel, body)
}
pub(crate) fn with_cache_dir<T>(
    cache: &Path,
    dir: PathBuf,
    cancel: &Cancel,
    body: impl FnOnce(&Path) -> Result<T, String>,
) -> Result<T, String> {
    let lock = preparation_lock::entry_lock(&dir);
    let _guard = preparation_lock::acquire(&lock, cancel)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let preparing = dir.join(".preparing");
    fs::write(&preparing, b"").map_err(|e| e.to_string())?;
    struct Preparing(PathBuf);
    impl Drop for Preparing {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }
    let _preparing = Preparing(preparing);
    // The marker is refreshed when the entry is used, making eviction independent of Windows access-time settings.
    let _ = fs::write(dir.join("last-used"), b"");
    let result = body(&dir);
    evict_cache(cache, std::slice::from_ref(&dir), 10 * 1024 * 1024 * 1024);
    result
}
fn thumbnail(ffmpeg: &Path, dir: &Path, a: &mut MediaAsset, cancel: &Cancel) -> Result<(), String> {
    let input = Path::new(&a.path);
    if a.kind != "audio" {
        // Transparent media keeps its alpha in a PNG thumbnail.
        let extension = if a.alpha_codec.is_some() {
            "png"
        } else {
            "jpg"
        };
        let thumb = dir.join(format!("thumbnail.{extension}"));
        if !thumb.is_file() {
            let temporary = dir.join(format!("thumbnail.partial.{extension}"));
            let mut args = strings(&["-hide_banner", "-loglevel", "error", "-y"]);
            let decoder = alpha_decoder(a);
            if let Some(decoder) = decoder {
                args.extend(strings(&["-c:v", decoder]));
            }
            let seek = format!("{}", (a.duration * 0.1).min(1.));
            // Transparent WebM may lack a seek index: decode from the start, then skip.
            if a.kind == "video" && decoder.is_none() {
                args.extend(strings(&["-ss", &seek]));
            }
            args.extend(strings(&["-i", &input.to_string_lossy()]));
            if a.kind == "video" && decoder.is_some() {
                args.extend(strings(&["-ss", &seek]));
            }
            args.extend(strings(&[
                "-frames:v",
                "1",
                "-vf",
                "scale=320:180:force_original_aspect_ratio=decrease",
                "-threads",
                "1",
                &temporary.to_string_lossy(),
            ]));
            let result = capture(ffmpeg, &args, cancel, 65536);
            if result.is_err() {
                let _ = fs::remove_file(&temporary);
            }
            result?;
            crate::model::replace_file(&temporary, &thumb)?;
        }
        a.thumbnail_path = Some(thumb.to_string_lossy().into_owned());
    }
    Ok(())
}
/// Shared inputs for preparing one asset's cache entry.
pub struct Preparation<'a> {
    pub ffmpeg: &'a Path,
    /// Available for automatic playback preparation; forced rebuilds always re-encode.
    pub remux_probe: Option<&'a Path>,
    pub cache: &'a Path,
    pub quality: u32,
    pub cancel: &'a Cancel,
    pub progress: &'a dyn Fn(f64),
    /// Receives the asset whenever more of its timeline artwork is ready.
    pub partial: &'a dyn Fn(&MediaAsset),
}
/// Thumbnail, filmstrip and waveform only, without transcoding a playback proxy.
pub fn prepare_artwork(job: &Preparation, mut a: MediaAsset) -> Result<MediaAsset, String> {
    let key = a.clone();
    with_entry(job.cache, &key, job.quality, job.cancel, |dir| {
        thumbnail(job.ffmpeg, dir, &mut a, job.cancel)?;
        analysis::timeline_artwork(job, dir, &mut a, 0.05)
    })?;
    (job.progress)(1.);
    Ok(a)
}
pub fn prepare(
    ffmpeg: &Path,
    cache: &Path,
    a: MediaAsset,
    quality: u32,
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<MediaAsset, String> {
    let job = Preparation {
        ffmpeg,
        remux_probe: None,
        cache,
        quality,
        cancel,
        progress,
        partial: &|_| {},
    };
    prepare_with(&job, a)
}
/// Thumbnail, playback proxy when needed, then timeline artwork.
pub fn prepare_with(job: &Preparation, mut a: MediaAsset) -> Result<MediaAsset, String> {
    let (ffmpeg, cancel) = (job.ffmpeg, job.cancel);
    let key = a.clone();
    with_entry(job.cache, &key, job.quality, cancel, |dir| {
        thumbnail(ffmpeg, dir, &mut a, cancel)?;
        (job.progress)(0.05);
        let direct = a.preview_path.as_deref() == Some(a.path.as_str());
        if let Some(path) = remux::cached_or_create(job, dir, &a)? {
            a.preview_path = Some(path.to_string_lossy().into_owned());
        } else {
            playback_proxy(ffmpeg, dir, &mut a, job.quality, cancel, job.progress)?;
        }
        analysis::timeline_artwork(job, dir, &mut a, if direct { 0.05 } else { 0.90 })
    })?;
    if managed_cache_size(job.cache) > 10 * 1024 * 1024 * 1024 {
        if let Some(path) = a
            .preview_path
            .as_ref()
            .filter(|path| path.as_str() != a.path)
        {
            let _ = fs::remove_file(path);
        }
        return Err("The preview cache is full. Choose a lower preview resolution or retry after the other media job finishes.".into());
    }
    (job.progress)(1.);
    Ok(a)
}
fn playback_proxy(
    ffmpeg: &Path,
    dir: &Path,
    a: &mut MediaAsset,
    quality: u32,
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<(), String> {
    if a.preview_path.as_deref() == Some(a.path.as_str()) {
        // Compatible originals are ready immediately; only derived artwork needs preparing.
    } else if a.kind == "image" {
        let preview = dir.join("preview.png");
        if !preview.exists() {
            let temporary = dir.join("preview.partial.png");
            let result = capture(
                ffmpeg,
                &strings(&[
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-i",
                    &a.path,
                    "-frames:v",
                    "1",
                    &temporary.to_string_lossy(),
                ]),
                cancel,
                65536,
            );
            if result.is_err() {
                let _ = fs::remove_file(&temporary);
            }
            result?;
            crate::model::replace_file(&temporary, &preview)?;
        }
        a.preview_path = Some(preview.to_string_lossy().into_owned());
    } else {
        let preview = dir.join(if a.kind == "audio" {
            "preview.m4a"
        } else {
            "preview.mp4"
        });
        if !preview.is_file() {
            let temp = dir.join(if a.kind == "audio" {
                "partial.m4a"
            } else {
                "partial.mp4"
            });
            let mut args = strings(&["-hide_banner", "-loglevel", "error", "-y"]);
            if let Some(decoder) = alpha_decoder(a) {
                args.extend(strings(&["-c:v", decoder]));
            }
            args.extend(strings(&["-i", &a.path]));
            if a.kind == "video" {
                let width = if a.width > 0 {
                    (quality * 16 / 9).min(a.width).max(2)
                } else {
                    quality * 16 / 9
                };
                let height = if a.height > 0 {
                    quality.min(a.height).max(2)
                } else {
                    quality
                };
                let filter=format!("scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30,format=yuv420p");
                args.extend(strings(&[
                    "-map", "0:v:0", "-map", "0:a:0?", "-vf", &filter, "-c:v", "libx264",
                    "-preset", "veryfast", "-crf", "24", "-threads", "2",
                ]));
            } else {
                args.extend(strings(&["-vn"]));
            }
            args.extend(strings(&[
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-ac",
                "2",
                "-ar",
                "48000",
                "-movflags",
                "+faststart",
                "-progress",
                "pipe:1",
                "-nostats",
                &temp.to_string_lossy(),
            ]));
            let result = run_progress(ffmpeg, &args, cancel, a.duration, &|v| {
                progress(0.05 + v * 0.85)
            });
            if result.is_err() {
                let _ = fs::remove_file(&temp);
            }
            result?;
            crate::model::replace_file(&temp, &preview)?;
        }
        a.preview_path = Some(preview.to_string_lossy().into_owned());
    }
    Ok(())
}
