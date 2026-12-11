use super::*;
pub struct ExportOutput<'a> {
    pub destination: &'a Path,
    pub frames: std::ops::Range<i64>,
}

pub fn export(
    ffmpeg: &Path,
    p: &Project,
    settings: &ExportSettings,
    destination: &Path,
    cache: &Path,
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<(), String> {
    export_frames(
        ffmpeg,
        p,
        settings,
        ExportOutput {
            destination,
            frames: 0..p.duration(),
        },
        cache,
        cancel,
        progress,
    )
}

pub fn export_frames(
    ffmpeg: &Path,
    p: &Project,
    settings: &ExportSettings,
    output: ExportOutput<'_>,
    cache: &Path,
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<(), String> {
    let ExportOutput {
        destination,
        frames,
    } = output;
    if p.duration() == 0 {
        return Err("Add something to the timeline before exporting.".into());
    }
    if frames.start < 0 || frames.is_empty() || frames.end > p.duration() {
        return Err("Choose a nonempty export range within the timeline.".into());
    }
    let seconds = p.fps.seconds(frames.end - frames.start);
    let missing = crate::transition_sources::missing_recipes(p);
    if !missing.is_empty() {
        return Err(format!(
            "\"{}\" uses an effect or transition from the content pack, which is not installed. Install the content pack or remove it before exporting.",
            missing.join("\", \"")
        ));
    }
    settings.validate()?;
    if p.assets
        .iter()
        .any(|a| media::same_path(Path::new(&a.path), destination))
    {
        return Err("Choose an export path different from your source media.".into());
    }
    let mut plan = plan(p, false)?;
    let parent = destination.parent().ok_or("Invalid export path.")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tempdir = cache.join(format!("export-{}", id()));
    fs::create_dir_all(&tempdir).map_err(|e| e.to_string())?;
    let temporary = parent.join(format!(".cutline-export-{}.{}", id(), settings.format));
    let result = (|| {
        // Read from the recordings themselves, before blurred copies take their place.
        let processed_audio = audio::prepare(&audio::Preparation {
            ffmpeg,
            plan: &plan,
            cache: &tempdir,
            cancel,
            frames: &frames,
            joined: true,
        })?;
        let picture = settings.kind() != media::ExportKind::Audio;
        for rc in &mut plan.clips {
            if picture
                && rc.clip.start < frames.end
                && rc.clip.start + rc.clip.duration > frames.start
                && super::footage_blur::enabled(rc, p)
            {
                rc.source = super::footage_blur::prepare(rc, p, ffmpeg, &tempdir, false, cancel)?
                    .to_string_lossy()
                    .into_owned();
                rc.clip.source_in = 0.;
            }
        }
        let segments = super::segments::Export {
            ffmpeg,
            project: p,
            plan: &plan,
            settings,
            audio: &processed_audio,
            directory: &tempdir,
        };
        let boundaries = boundaries(p, &plan, settings, &frames);
        let concat = super::segments::encode(&segments, &boundaries, cancel, progress)?;
        let concatpath = tempdir.join("concat.txt");
        fs::write(&concatpath, concat).map_err(|e| e.to_string())?;
        let mut args = media::strings(&[
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            &concatpath.to_string_lossy(),
        ]);
        args.extend(encoding::finish_args(settings));
        args.extend(media::strings(&[
            "-t",
            &seconds.to_string(),
            "-progress",
            "pipe:1",
            "-nostats",
            &temporary.to_string_lossy(),
        ]));
        media::run_progress(ffmpeg, &args, cancel, seconds, &|v| {
            progress(0.75 + v * 0.25)
        })?;
        crate::model::replace_file(&temporary, destination)?;
        Ok(())
    })();
    let _ = fs::remove_dir_all(&tempdir);
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Interval edges: bounded intervals keep long timelines from opening every source
/// decoder at once, and each interval's layers span it entirely.
fn boundaries(
    p: &Project,
    plan: &RenderPlan,
    settings: &ExportSettings,
    frames: &std::ops::Range<i64>,
) -> Vec<i64> {
    let mut boundaries = vec![frames.start, frames.end];
    for rc in &plan.clips {
        if rc.clip.start >= frames.end || rc.clip.start + rc.clip.duration <= frames.start {
            continue;
        }
        boundaries.push(rc.clip.start);
        boundaries.push(rc.clip.start + rc.clip.duration);
        if let Some(tr) = &rc.clip.transition {
            boundaries.push((rc.clip.start + tr.frames).min(rc.clip.start + rc.clip.duration));
        }
        if rc.kind == "video" {
            super::picture_transform::add_boundaries(&mut boundaries, &rc.clip, p);
        }
        super::ported_export::add_boundaries(&mut boundaries, &rc.clip, p, settings);
        super::title_template::export::add_boundaries(&mut boundaries, &rc.clip, p);
    }
    let step = p.fps.frames(15.).max(1);
    let mut at = frames.start + step;
    while at < frames.end {
        boundaries.push(at);
        at += step
    }
    boundaries.retain(|point| (frames.start..=frames.end).contains(point));
    boundaries.sort();
    boundaries.dedup();
    boundaries
}
