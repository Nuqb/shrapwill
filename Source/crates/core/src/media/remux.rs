use super::*;

// Only copy streams already suitable for an MP4 playback proxy. A decoder
// failure or an explicit quality rebuild always goes through the full encoder.
fn audio_args_for_copyable_video(value: &Value) -> Option<&'static [&'static str]> {
    let streams = value["streams"].as_array()?;
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1)?;
    if video["codec_name"] != "h264" || !direct::video_supported(video, "mp4") {
        return None;
    }
    let audio = streams.iter().find(|s| s["codec_type"] == "audio");
    if audio.is_none_or(|s| {
        s["codec_name"] == "aac"
            && s["profile"] == "LC"
            && s["channels"].as_u64().is_some_and(|n| n <= 2)
    }) {
        Some(&["-c:a", "copy"])
    } else {
        Some(&["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"])
    }
}

pub(super) fn cached_or_create(
    job: &Preparation,
    dir: &Path,
    asset: &MediaAsset,
) -> Result<Option<PathBuf>, String> {
    let Some(ffprobe) = job.remux_probe else {
        return Ok(None);
    };
    let input = Path::new(&asset.path);
    let ext = input
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    if asset.preview_path.as_deref() == Some(asset.path.as_str())
        || asset.kind != "video"
        || asset.width > job.quality * 16 / 9
        || asset.height > job.quality
        || !["mkv", "mov", "mp4", "m4v"]
            .iter()
            .any(|e| ext.eq_ignore_ascii_case(e))
    {
        return Ok(None);
    }
    let output = dir.join("remux.mp4");
    if dir.join("preview.mp4").is_file() {
        return Ok(None);
    }
    if output.is_file() {
        return Ok(Some(output));
    }
    let metadata = match probe::streams(ffprobe, input, job.cancel) {
        Ok(value) => value,
        Err(error) if job.cancel.load(Ordering::Relaxed) => return Err(error),
        Err(_) => return Ok(None),
    };
    let Some(audio_args) = audio_args_for_copyable_video(&metadata) else {
        return Ok(None);
    };
    let temporary = dir.join("remux.partial.mp4");
    let mut args = strings(&["-hide_banner", "-loglevel", "error", "-y", "-i"]);
    args.push(asset.path.clone());
    args.extend(strings(&[
        "-map", "0:V:0", "-map", "0:a:0?", "-c:v", "copy",
    ]));
    args.extend(strings(audio_args));
    args.extend(strings(&[
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:1",
        "-nostats",
    ]));
    args.push(temporary.to_string_lossy().into_owned());
    if let Err(error) = run_progress(job.ffmpeg, &args, job.cancel, asset.duration, &|v| {
        (job.progress)(0.05 + v * 0.80)
    }) {
        let _ = fs::remove_file(temporary);
        return if job.cancel.load(Ordering::Relaxed) {
            Err(error)
        } else {
            Ok(None)
        };
    }
    crate::model::replace_file(&temporary, &output)?;
    Ok(Some(output))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_copy_browser_compatible_streams() {
        let video = json!({"codec_type":"video","codec_name":"h264","pix_fmt":"yuv420p","width":1280,"height":720});
        let cover =
            json!({"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}});
        let mut audio =
            json!({"codec_type":"audio","codec_name":"aac","profile":"LC","channels":2});
        let args = |s| audio_args_for_copyable_video(&json!({"streams":s}));
        assert_eq!(
            args(vec![cover, video.clone(), audio.clone()]),
            Some(&["-c:a", "copy"][..])
        );
        assert_eq!(args(vec![video.clone()]), Some(&["-c:a", "copy"][..]));
        audio["channels"] = json!(6);
        assert_eq!(args(vec![video.clone(), audio]).unwrap()[1], "aac");
        for (field, value) in [
            ("color_transfer", "smpte2084"),
            ("pix_fmt", "yuv420p10le"),
            ("codec_name", "mpeg4"),
        ] {
            let mut incompatible = video.clone();
            incompatible[field] = json!(value);
            assert!(args(vec![incompatible]).is_none());
        }
    }
}
