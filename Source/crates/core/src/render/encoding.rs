//! Bounded FFmpeg threading and codec arguments shared by export intervals.
use super::plan::RenderClip;
use crate::{
    media::{self, ExportKind, ExportSettings},
    Project,
};
use std::path::Path;

fn budget(cap: usize) -> String {
    let available = std::thread::available_parallelism().map_or(2, usize::from);
    (available / 2).clamp(1, cap).to_string()
}
/// Transparent WebM is decoded with libvpx from its first frame: these files often
/// have a single keyframe and no seek index, so a fast input seek lands mid-stream.
/// Returns the decoder when this clip reads such a file directly.
pub(super) fn full_decode(rc: &RenderClip, p: &Project) -> Option<&'static str> {
    let asset = rc
        .clip
        .media_id
        .as_ref()
        .and_then(|id| p.assets.iter().find(|a| &a.id == id))?;
    // The probed codec, or the file header for media added without a probe.
    (rc.source == asset.path)
        .then(|| {
            media::alpha_decoder(asset)
                .or_else(|| media::webm::alpha_decoder(Path::new(&asset.path)))
        })
        .flatten()
}
/// Seconds into the source file at which an export interval starts for this clip.
pub(super) fn source_offset(rc: &RenderClip, start: i64, p: &Project) -> f64 {
    rc.clip.source_in + p.fps.seconds(start - rc.clip.start)
}
/// Filter prefix that skips to the interval start for clips decoded from the beginning.
pub(super) fn trim_prefix(rc: &RenderClip, start: i64, p: &Project, audio: bool) -> String {
    if full_decode(rc, p).is_none() {
        return String::new();
    }
    let offset = source_offset(rc, start, p);
    format!("{}trim=start={offset},", if audio { "a" } else { "" })
}
/// Options that start every export command, before its inputs.
pub(super) fn global_args() -> Vec<String> {
    media::strings(&[
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-filter_complex_threads",
        &budget(4),
    ])
}
pub(super) fn input_args(active: &[&RenderClip], start: i64, end: i64, p: &Project) -> Vec<String> {
    let mut args = global_args();
    args.extend(clip_inputs(active, start, end, p));
    args
}
/// One input per clip for the frames from `start` to `end`.
pub(super) fn clip_inputs(
    active: &[&RenderClip],
    start: i64,
    end: i64,
    p: &Project,
) -> Vec<String> {
    let mut args = vec![];
    for rc in active {
        let offset = source_offset(rc, start, p);
        let image = rc.clip.title.is_some()
            || rc
                .clip
                .media_id
                .as_ref()
                .and_then(|id| p.assets.iter().find(|a| &a.id == id))
                .is_some_and(|a| a.kind == "image");
        if rc.clip.is_effect_layer() {
            // Effect layers have no media; a tiny placeholder keeps input indices aligned.
            args.extend(media::strings(&[
                "-f",
                "lavfi",
                "-t",
                &p.fps.seconds(end - start).to_string(),
                "-i",
                &format!("color=c=black@0:s=16x16:r={}/{}", p.fps.num, p.fps.den),
            ]));
            continue;
        }
        let decoder = full_decode(rc, p);
        args.extend(media::strings(&["-threads", "2"]));
        if let Some(decoder) = decoder {
            args.extend(media::strings(&["-c:v", decoder]));
        }
        if image {
            args.extend(media::strings(&[
                "-loop",
                "1",
                "-framerate",
                &format!("{}/{}", p.fps.num, p.fps.den),
            ]));
        } else if decoder.is_none() {
            args.extend(media::strings(&["-ss", &offset.to_string()]));
        }
        // Full decodes read through the offset and are trimmed in the filter graph.
        let span = p.fps.seconds(end - start) + if decoder.is_some() { offset } else { 0. };
        args.extend(media::strings(&["-t", &span.to_string(), "-i", &rc.source]));
    }
    args
}
/// Where one interval's encoder writes.
pub(super) struct SegmentOutput<'a> {
    pub script: &'a Path,
    pub file: &'a Path,
    pub fps: f64,
}

/// Encoder arguments for one interval, whose filters end both streams exactly. Audio stays uncompressed until the intervals are
/// joined; an image's frame is kept lossless.
pub(super) fn output_args(settings: &ExportSettings, output: &SegmentOutput<'_>) -> Vec<String> {
    let mut args = media::strings(&["-filter_complex_script", &output.script.to_string_lossy()]);
    match settings.kind() {
        ExportKind::Audio => {}
        ExportKind::Image => args.extend(media::strings(&["-map", "[vout]", "-c:v", "ffv1"])),
        ExportKind::Video => {
            args.extend(media::strings(&["-map", "[vout]"]));
            args.extend(video_codec_args(settings, output.fps));
        }
    }
    args.extend(media::strings(&[
        "-map",
        "[aout]",
        "-c:a",
        "pcm_s16le",
        "-progress",
        "pipe:1",
        "-nostats",
        &output.file.to_string_lossy(),
    ]));
    args
}

/// 0 for draft, 1 for balanced and 2 for high quality.
fn quality_level(settings: &ExportSettings) -> usize {
    match settings.quality.as_str() {
        "draft" => 0,
        "high" => 2,
        _ => 1,
    }
}

fn video_codec_args(settings: &ExportSettings, fps: f64) -> Vec<String> {
    let level = quality_level(settings);
    if !settings.software() {
        let kbps = hardware_kbps(settings, fps);
        return media::strings(&[
            "-c:v",
            &settings.encoder,
            "-b:v",
            &format!("{kbps}k"),
            "-maxrate",
            &format!("{}k", kbps * 3 / 2),
            "-bufsize",
            &format!("{}k", kbps * 2),
        ]);
    }
    let preset = ["veryfast", "fast", "medium"][level];
    match settings.codec.as_str() {
        "hevc" => media::strings(&[
            "-c:v",
            "libx265",
            "-crf",
            ["28", "24", "20"][level],
            "-preset",
            preset,
            "-x265-params",
            &format!("pools={}:log-level=error", budget(8)),
        ]),
        "vp9" => media::strings(&[
            "-c:v",
            "libvpx-vp9",
            "-crf",
            ["37", "32", "27"][level],
            "-b:v",
            "0",
            "-deadline",
            "good",
            "-cpu-used",
            ["6", "4", "3"][level],
            "-row-mt",
            "1",
            "-threads",
            &budget(8),
        ]),
        _ => media::strings(&[
            "-c:v",
            "libx264",
            "-crf",
            ["25", "21", "17"][level],
            "-preset",
            preset,
            "-threads",
            &budget(8),
        ]),
    }
}

/// Hardware encoders hold a bit rate that grows with the picture size and frame rate:
/// at 1080p60, 6, 12 or 20 Mbit/s for H.264, and about a third less for H.265.
pub(super) fn hardware_kbps(settings: &ExportSettings, fps: f64) -> u64 {
    let bits_per_pixel = [0.05, 0.1, 0.16][quality_level(settings)];
    let efficiency = if settings.codec == "hevc" { 0.7 } else { 1. };
    let pixels = f64::from(settings.width) * f64::from(settings.height) * fps;
    (pixels * bits_per_pixel * efficiency / 1000.)
        .round()
        .max(500.) as u64
}

/// Codec arguments that turn the joined intervals into the finished file.
pub(super) fn finish_args(settings: &ExportSettings) -> Vec<String> {
    let level = quality_level(settings);
    let format = settings.format.as_str();
    match settings.kind() {
        ExportKind::Image => {
            let mut args = media::strings(&["-map", "0:v", "-frames:v", "1", "-update", "1"]);
            args.extend(if format == "jpg" {
                media::strings(&["-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj444p"])
            } else {
                media::strings(&["-c:v", "png"])
            });
            args
        }
        ExportKind::Audio => {
            let mut args = media::strings(&["-vn", "-ar", "48000", "-ac", "2", "-c:a"]);
            args.extend(match format {
                "mp3" => media::strings(&["libmp3lame", "-b:a", ["128k", "192k", "320k"][level]]),
                "m4a" => media::strings(&[
                    "aac",
                    "-b:a",
                    ["128k", "192k", "256k"][level],
                    "-movflags",
                    "+faststart",
                ]),
                "flac" => media::strings(&["flac"]),
                _ => media::strings(&["pcm_s16le"]),
            });
            args
        }
        ExportKind::Video => {
            let apple = matches!(format, "mp4" | "mov");
            let mut args = media::strings(&["-c:v", "copy"]);
            if apple && settings.codec == "hevc" {
                // Lets Apple players open H.265 files.
                args.extend(media::strings(&["-tag:v", "hvc1"]));
            }
            let audio = if format == "webm" { "libopus" } else { "aac" };
            args.extend(media::strings(&[
                "-c:a", audio, "-b:a", "192k", "-ar", "48000", "-ac", "2",
            ]));
            if apple {
                args.extend(media::strings(&["-movflags", "+faststart"]));
            }
            args
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardware_bit_rates_follow_quality_size_and_codec() {
        let at = |quality: &str, codec: &str| {
            let settings = ExportSettings {
                quality: quality.into(),
                codec: codec.into(),
                ..Default::default()
            };
            hardware_kbps(&settings, 60.) / 1000
        };
        assert_eq!(
            [
                at("draft", "h264"),
                at("balanced", "h264"),
                at("high", "h264")
            ],
            [6, 12, 19]
        );
        assert_eq!(at("high", "hevc"), 13);
    }
}
