//! Mix adjacent decoded footage frames before applying clip transforms and effects.
use super::RenderClip;
use crate::{
    media::{self, Cancel},
    Project,
};
use std::{
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
};

fn filter(rc: &RenderClip, project: &Project, preview: bool, alpha: bool) -> String {
    let settings = &rc.clip.props.video;
    let span = (1 + u32::from(settings.blur_range) * 7 / 100) * 2;
    let past = match settings.blur_direction.as_str() {
        "forward" => 0,
        "backward" => span,
        _ => span / 2,
    };
    let future = span - past;
    let count = rc.clip.duration;
    let amount = f64::from(settings.blur_intensity) / 100.;
    let scale = if preview {
        ",scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    } else {
        ""
    };
    let pixel = if alpha {
        ",format=gbrap,premultiply=inplace=1"
    } else {
        ""
    };
    let finish = if alpha {
        ",unpremultiply=inplace=1"
    } else {
        ""
    };
    format!("[0:v]setpts=PTS-STARTPTS,fps={}/{},trim=end_frame={count},tpad=stop=-1:stop_mode=clone,trim=end_frame={count}{scale}{pixel},split[base][window];[window]tpad=start={past}:start_mode=clone:stop={future}:stop_mode=clone,tmix=frames={},trim=start_frame={span},setpts=PTS-STARTPTS[mixed];[base][mixed]blend=all_expr='A*(1-{amount})+B*{amount}':shortest=1{finish}[v]",project.fps.num,project.fps.den,span+1)
}

pub fn enabled(rc: &RenderClip, p: &Project) -> bool {
    let v = &rc.clip.props.video;
    rc.kind == "video"
        && v.footage_blur_enabled
        && v.blur_range > 0
        && v.blur_intensity > 0
        && p.assets
            .iter()
            .any(|a| Some(&a.id) == rc.clip.media_id.as_ref() && a.kind == "video")
}

pub fn prepare(
    rc: &RenderClip,
    p: &Project,
    ffmpeg: &Path,
    root: &Path,
    preview: bool,
    cancel: &Cancel,
) -> Result<PathBuf, String> {
    let asset = p
        .assets
        .iter()
        .find(|a| Some(&a.id) == rc.clip.media_id.as_ref())
        .ok_or("Missing footage")?;
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    let v = &rc.clip.props.video;
    (
        media::cache_key(asset, 0),
        rc.clip.source_in.to_bits(),
        rc.clip.duration,
        p.fps.num,
        p.fps.den,
        v.blur_range,
        v.blur_intensity,
        &v.blur_direction,
        preview,
    )
        .hash(&mut hash);
    let dir = root.join(format!("footage-blur-{:016x}", hash.finish()));
    if preview {
        return media::with_cache_dir(root, dir, cancel, |cache| {
            encode(rc, p, ffmpeg, cache, preview, cancel, asset)
        });
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    encode(rc, p, ffmpeg, &dir, preview, cancel, asset)
}
fn encode(
    rc: &RenderClip,
    p: &Project,
    ffmpeg: &Path,
    dir: &Path,
    preview: bool,
    cancel: &Cancel,
    asset: &crate::MediaAsset,
) -> Result<PathBuf, String> {
    let decoder =
        media::alpha_decoder(asset).or_else(|| media::webm::alpha_decoder(Path::new(&asset.path)));
    let alpha = decoder.is_some();
    let ext = if preview {
        if alpha {
            "webm"
        } else {
            "mp4"
        }
    } else {
        "mkv"
    };
    let out = dir.join(format!("picture.{ext}"));
    if out.is_file() {
        return Ok(out);
    }
    let part = dir.join(format!("{}.{}", crate::id(), ext));
    let mut args = media::strings(&[
        "-v",
        "error",
        "-threads",
        "2",
        "-filter_complex_threads",
        "2",
    ]);
    if let Some(codec) = decoder {
        args.extend(media::strings(&["-c:v", codec]));
    }
    let start = rc.clip.source_in.to_string();
    if decoder.is_none() {
        args.extend(media::strings(&["-ss", &start]));
    }
    args.extend(media::strings(&["-i", &asset.path]));
    let mut graph = filter(rc, p, preview, alpha);
    if decoder.is_some() {
        graph = graph.replacen("[0:v]", &format!("[0:v]trim=start={start},"), 1);
    }
    args.extend(media::strings(&["-filter_complex", &graph, "-map", "[v]"]));
    if preview {
        args.push("-an".into());
    } else if asset.has_audio {
        args.extend(media::strings(&["-map", "0:a:0?", "-c:a", "pcm_s24le"]));
        if decoder.is_some() {
            args.extend(media::strings(&[
                "-af",
                &format!("atrim=start={start},asetpts=PTS-STARTPTS"),
            ]));
        }
    }
    if !preview {
        args.extend(media::strings(&["-c:v", "ffv1", "-pix_fmt", "bgra"]));
    } else if alpha {
        args.extend(media::strings(&[
            "-c:v",
            "libvpx-vp9",
            "-pix_fmt",
            "yuva420p",
            "-deadline",
            "realtime",
            "-cpu-used",
            "8",
        ]));
    } else {
        args.extend(media::strings(&[
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ]));
    }
    args.extend(media::strings(&[
        "-threads",
        "2",
        "-t",
        &p.fps.seconds(rc.clip.duration).to_string(),
        &part.to_string_lossy(),
    ]));
    let result = media::capture(ffmpeg, &args, cancel, 4096).and_then(|_| {
        if !out.is_file() {
            fs::rename(&part, &out)
                .or_else(|e| if out.is_file() { Ok(()) } else { Err(e) })
                .map_err(|e| e.to_string())?;
        }
        Ok(out)
    });
    let _ = fs::remove_file(part);
    result
}
