//! Filmstrip images, decoded in chunks of frames that can run in parallel.
use super::super::*;
use super::mp4_index::{self, KeyframeIndex};
use std::{
    io::{Seek, Write},
    sync::Arc,
};

const TILE_HEIGHT: u32 = 54;
/// Frames per chunk image; each chunk is one decoding task.
pub(super) const CHUNK_FRAMES: u32 = 25;

/// How an asset's filmstrip divides into evenly spaced frames and chunk images.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct StripPlan {
    pub frames: u32,
    pub chunks: usize,
    pub tile: (u32, u32),
    pub extension: &'static str,
}

/// Frames in the strip: roughly two per second, enough to tell scenes apart
/// when zoomed in, bounded so the strip stays a few small images.
pub(super) fn frame_count(duration: f64) -> u32 {
    ((duration * 2.).ceil() as u32).clamp(12, 400)
}

fn tile(a: &MediaAsset) -> (u32, u32) {
    let aspect = if a.width > 0 && a.height > 0 {
        a.width as f64 / a.height as f64
    } else {
        16. / 9.
    };
    let width = ((TILE_HEIGHT as f64 * aspect / 2.).round() as u32 * 2).clamp(24, 192);
    (width, TILE_HEIGHT)
}

pub(super) fn plan(a: &MediaAsset) -> Option<StripPlan> {
    if a.kind != "video" || a.duration <= 0. {
        return None;
    }
    let frames = frame_count(a.duration);
    Some(StripPlan {
        frames,
        chunks: frames.div_ceil(CHUNK_FRAMES) as usize,
        tile: tile(a),
        // Transparent media keeps its alpha in PNG.
        extension: if a.alpha_codec.is_some() {
            "png"
        } else {
            "jpg"
        },
    })
}

pub(super) fn chunk_path(dir: &Path, plan: &StripPlan, index: usize) -> PathBuf {
    dir.join(format!("filmstrip-v2-{index:03}.{}", plan.extension))
}

/// Decoder choices from fastest to most tolerant. Hardware decoding falls back
/// to software inside FFmpeg; full decoding covers keyframes sparser than a chunk.
fn attempts(a: &MediaAsset) -> Vec<(bool, bool)> {
    let opaque = alpha_decoder(a).is_none();
    let keyframes = opaque && a.duration > 120.;
    // Starting a D3D decoder for each short 720p strip costs more than decoding it.
    let pixels = u64::from(a.width) * u64::from(a.height);
    let hardware = opaque && cfg!(windows) && pixels > 1280 * 720;
    let mut list = vec![(hardware, keyframes), (false, keyframes), (false, false)];
    list.dedup();
    list
}

fn chunk_args(
    a: &MediaAsset,
    plan: &StripPlan,
    index: usize,
    (hardware, keyframes): (bool, bool),
) -> Vec<String> {
    let seconds_per_frame = a.duration / plan.frames as f64;
    let first = index as u32 * CHUNK_FRAMES;
    let count = CHUNK_FRAMES.min(plan.frames - first);
    let start = first as f64 * seconds_per_frame;
    let length = count as f64 * seconds_per_frame;
    let mut args = strings(&["-hide_banner", "-loglevel", "error", "-y"]);
    if hardware {
        args.extend(strings(&["-hwaccel", "d3d11va"]));
    } else {
        args.extend(strings(&["-threads", "2"]));
    }
    if let Some(decoder) = alpha_decoder(a) {
        args.extend(strings(&["-c:v", decoder]));
    }
    if keyframes {
        // Discarding non-keyframe packets in the demuxer skips them on disk too.
        args.extend(strings(&["-discard:v", "nokey", "-skip_frame", "nokey"]));
    }
    if index > 0 {
        args.extend(strings(&["-ss", &format!("{start:.6}")]));
    }
    args.extend(strings(&["-t", &format!("{length:.6}"), "-i", &a.path]));
    // Cloning the last frame fills chunks whose final keyframe lands early.
    let filter = format!(
        "tpad=stop_mode=clone:stop_duration={length:.6},fps={}/{},scale={}:{},setsar=1,tile={count}x1",
        plan.frames as u64 * 1000,
        (a.duration * 1000.).round().max(1.) as u64,
        plan.tile.0,
        plan.tile.1,
    );
    args.extend(strings(&[
        "-an",
        "-sn",
        "-filter_threads",
        "1",
        "-vf",
        &filter,
        "-frames:v",
        "1",
        "-threads",
        "1",
    ]));
    args
}

/// Long opaque footage has its keyframes read directly when the movie
/// header lists them.
pub(super) fn keyframe_index(
    a: &MediaAsset,
    video: Option<KeyframeIndex>,
) -> Option<Arc<KeyframeIndex>> {
    let eligible = a.kind == "video" && a.duration > 120. && alpha_decoder(a).is_none();
    eligible.then(|| video.map(Arc::new)).flatten()
}

/// One asset's filmstrip inputs, shared by all of its chunk tasks.
pub(super) struct Strip<'a> {
    pub ffmpeg: &'a Path,
    pub dir: &'a Path,
    pub asset: &'a MediaAsset,
    pub plan: &'a StripPlan,
    /// Keyframe positions when the file's index could be read directly.
    pub keys: Option<&'a Arc<KeyframeIndex>>,
    pub cancel: &'a Cancel,
}

/// The keyframe shown for each frame of a chunk, at the same times the
/// regular decoder would sample.
fn chunk_keyframes(strip: &Strip, keys: &KeyframeIndex, index: usize) -> Vec<mp4_index::Keyframe> {
    let seconds_per_frame = strip.asset.duration / strip.plan.frames as f64;
    let first = index as u32 * CHUNK_FRAMES;
    (first..(first + CHUNK_FRAMES).min(strip.plan.frames))
        .map(|frame| keys.at(frame as f64 * seconds_per_frame))
        .collect()
}

/// Decodes an elementary stream from standard input into one tiled image.
fn keyframe_chunk_args(
    plan: &StripPlan,
    keys: &KeyframeIndex,
    frames: usize,
    output: &Path,
) -> Vec<String> {
    let filter = format!(
        "scale={}:{},setsar=1,tile={frames}x1",
        plan.tile.0, plan.tile.1
    );
    let mut args = strings(&["-hide_banner", "-loglevel", "error", "-y", "-threads", "2"]);
    args.extend(strings(&[
        "-f",
        keys.codec.format(),
        "-i",
        "pipe:0",
        "-an",
        "-sn",
    ]));
    args.extend(strings(&["-vf", &filter, "-frames:v", "1"]));
    args.push(output.to_string_lossy().into_owned());
    args
}

/// Writes each keyframe as Annex B, reading a sample once when neighbouring
/// frames share it. Cancelling kills the decoder, which ends this with a
/// broken pipe.
fn feed_keyframes(
    source: &Path,
    keys: &KeyframeIndex,
    frames: &[mp4_index::Keyframe],
    input: &mut impl Write,
) -> std::io::Result<()> {
    let mut file = fs::File::open(source)?;
    let mut previous: Option<(u64, Vec<u8>)> = None;
    for key in frames {
        let reuse = previous
            .as_ref()
            .is_some_and(|(offset, _)| *offset == key.offset);
        if !reuse {
            let mut sample = vec![0; key.size as usize];
            file.seek(std::io::SeekFrom::Start(key.offset))?;
            file.read_exact(&mut sample)?;
            let unit = keys.annex_b(&sample).ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::InvalidData, "Malformed keyframe")
            })?;
            previous = Some((key.offset, unit));
        }
        if let Some((_, unit)) = &previous {
            input.write_all(unit)?;
        }
    }
    Ok(())
}

/// Reads each keyframe straight from the file and pipes it to the decoder,
/// so a chunk costs a couple of dozen small reads instead of a full scan.
fn chunk_from_keyframes(
    strip: &Strip,
    keys: &Arc<KeyframeIndex>,
    index: usize,
    output: &Path,
) -> Result<(), String> {
    let frames = chunk_keyframes(strip, keys, index);
    let args = keyframe_chunk_args(strip.plan, keys, frames.len(), output);
    let source = PathBuf::from(&strip.asset.path);
    let keys = Arc::clone(keys);
    run_with_input(strip.ffmpeg, &args, strip.cancel, move |mut input| {
        feed_keyframes(&source, &keys, &frames, &mut input)
    })
}

/// Writes one chunk image, reusing a cached one.
pub(super) fn chunk(strip: &Strip, index: usize) -> Result<PathBuf, String> {
    let (plan, cancel) = (strip.plan, strip.cancel);
    let path = chunk_path(strip.dir, plan, index);
    if path.is_file() {
        return Ok(path);
    }
    let temporary = strip
        .dir
        .join(format!("filmstrip.partial-{index:03}.{}", plan.extension));
    if let Some(keys) = strip.keys {
        let made = chunk_from_keyframes(strip, keys, index, &temporary);
        if made.is_ok() && temporary.is_file() {
            crate::model::replace_file(&temporary, &path)?;
            return Ok(path);
        }
        let _ = fs::remove_file(&temporary);
        if cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
    }
    let mut error = String::new();
    for attempt in attempts(strip.asset) {
        let mut args = chunk_args(strip.asset, plan, index, attempt);
        args.push(temporary.to_string_lossy().into_owned());
        let result = capture(strip.ffmpeg, &args, cancel, 65536);
        match result {
            Ok(_) if temporary.is_file() => {
                crate::model::replace_file(&temporary, &path)?;
                return Ok(path);
            }
            Ok(_) => error = "The media tool produced no filmstrip image.".into(),
            Err(e) => error = e,
        }
        let _ = fs::remove_file(&temporary);
        if cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
    }
    Err(error)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn video(duration: f64) -> MediaAsset {
        let mut a: MediaAsset = serde_json::from_value(serde_json::json!({
            "id": "a", "path": "in.mp4", "name": "in.mp4", "kind": "video",
            "duration": duration, "width": 1920, "height": 1080, "hasAudio": true,
            "previewPath": null, "thumbnailPath": null
        }))
        .unwrap();
        a.missing = false;
        a
    }

    #[test]
    fn long_video_splits_into_chunks_of_keyframes_tried_on_the_gpu_first() {
        let a = video(905.9);
        let plan = plan(&a).unwrap();
        assert_eq!((plan.frames, plan.chunks, plan.tile), (400, 16, (96, 54)));
        assert_eq!(attempts(&a)[0], (cfg!(windows), true));
        assert_eq!(attempts(&a).last(), Some(&(false, false)));
        let last = chunk_args(&a, &plan, 15, (false, true)).join(" ");
        assert!(last.contains("-ss 849.28"), "{last}");
        assert!(last.contains("tile=25x1"), "{last}");
    }

    #[test]
    fn short_video_decodes_every_frame_and_sizes_the_last_chunk() {
        let a = video(30.);
        let plan = plan(&a).unwrap();
        assert_eq!((plan.frames, plan.chunks), (60, 3));
        assert!(attempts(&a).iter().all(|&(_, keyframes)| !keyframes));
        assert!(chunk_args(&a, &plan, 2, (false, false))
            .join(" ")
            .contains("tile=10x1"));
        assert_eq!(frame_count(7200.), 400);
        assert_eq!(frame_count(1.), 12);
    }
}
