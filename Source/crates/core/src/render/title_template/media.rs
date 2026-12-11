//! Media-layer decoding through FFmpeg with matte alpha.
//!
//! A matte's coverage is its brightest channel, so gray mattes and mattes stored as pure
//! green (0, 255, 0) both read as fully opaque where they are lit.
//!
//! Frames are decoded in short sequential windows at the template frame rate and already
//! scaled to their output size, so memory stays bounded by the window budget.
use crate::media::{self, Cancel};
use crate::model::MediaLayer;
use resvg::tiny_skia::{IntSize, Pixmap};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::Relaxed;

/// Upper bound for one layer's decoded window (color plus matte).
const WINDOW_BYTES: usize = 96 * 1024 * 1024;

pub struct MediaSettings {
    pub ffmpeg: PathBuf,
    pub cancel: Cancel,
    /// Frames decoded per window; 1 suits random access, larger values suit export.
    pub window_frames: usize,
}

pub(super) struct FrameRequest<'a> {
    pub layer_index: usize,
    pub layer: &'a MediaLayer,
    pub video: PathBuf,
    pub alpha: Option<PathBuf>,
    /// Seconds since the layer started.
    pub local: f64,
    pub fps: f64,
    pub size: (u32, u32),
}

struct Window {
    first: i64,
    size: (u32, u32),
    frames: Vec<Pixmap>,
}

pub(super) struct MediaDecoder {
    settings: MediaSettings,
    windows: HashMap<usize, Window>,
}

fn is_still(path: &Path) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    ["png", "jpg", "jpeg", "webp", "bmp"].contains(&ext.to_ascii_lowercase().as_str())
}

/// Source frame index for a layer-local time, honoring looping and the source length.
fn source_frame(layer: &MediaLayer, local: f64, fps: f64) -> i64 {
    let mut time = layer.source_in + local.max(0.);
    if layer.source_duration > 0. {
        time = if layer.r#loop {
            time % layer.source_duration
        } else {
            time.min((layer.source_duration - 1. / fps).max(0.))
        };
    }
    (time * fps + 1e-6).floor() as i64
}

struct DecodeJob<'a> {
    path: &'a Path,
    first: i64,
    frames: usize,
    fps: f64,
    size: (u32, u32),
    /// Decode an RGB matte instead of straight RGBA color.
    matte: bool,
}

impl DecodeJob<'_> {
    fn pixel_format(&self) -> &'static str {
        if self.matte {
            "rgb24"
        } else {
            "rgba"
        }
    }
    fn channels(&self) -> usize {
        if self.matte {
            3
        } else {
            4
        }
    }
}

/// Where the window's start time goes: before the input (a fast seek to the nearest
/// keyframe) or after it (decoding from the start and dropping earlier frames).
#[derive(Clone, Copy, PartialEq)]
enum Seek {
    Input,
    Output,
}

fn decode_args(job: &DecodeJob<'_>, seek: Seek) -> Vec<String> {
    let (w, h) = job.size;
    let format = job.pixel_format();
    let mut args = media::strings(&["-v", "error", "-threads", "2"]);
    // FFmpeg's built-in VP8/VP9 decoders drop the alpha plane; the libvpx decoder matching
    // the stream keeps it. Forcing the VP9 decoder on a VP8 stream would fail.
    if let Some(decoder) = media::webm::alpha_decoder(job.path).filter(|_| !job.matte) {
        args.extend(media::strings(&["-c:v", decoder]));
    }
    let start = (!is_still(job.path)).then(|| (job.first as f64 / job.fps).to_string());
    let input = job.path.to_string_lossy();
    match (&start, seek) {
        (Some(start), Seek::Input) => args.extend(media::strings(&["-ss", start, "-i", &input])),
        (Some(start), Seek::Output) => args.extend(media::strings(&["-i", &input, "-ss", start])),
        (None, _) => args.extend(media::strings(&["-i", &input])),
    }
    let filter = format!(
        "fps={},scale={w}:{h}:flags=bilinear,format={format}",
        job.fps
    );
    let frames = job.frames.to_string();
    args.extend(media::strings(&["-frames:v", &frames, "-vf", &filter]));
    args.extend(media::strings(&[
        "-f", "rawvideo", "-pix_fmt", format, "pipe:1",
    ]));
    args
}

fn decode(settings: &MediaSettings, job: &DecodeJob<'_>) -> Result<Vec<Vec<u8>>, String> {
    let frame_bytes = (job.size.0 * job.size.1) as usize * job.channels();
    let limit = frame_bytes * job.frames;
    let run = |seek| {
        media::capture(
            &settings.ffmpeg,
            &decode_args(job, seek),
            &settings.cancel,
            limit,
        )
    };
    // Some short WebM files have no seek index, so a fast seek lands between keyframes and
    // the libvpx decoders reject the stream; decoding from the start always works.
    let data = match run(Seek::Input) {
        Err(_) if job.first > 0 && !is_still(job.path) && !settings.cancel.load(Relaxed) => {
            run(Seek::Output)?
        }
        result => result?,
    };
    let frames = data.chunks_exact(frame_bytes);
    Ok(if job.matte {
        frames.map(matte_coverage).collect()
    } else {
        frames.map(<[u8]>::to_vec).collect()
    })
}

/// One coverage byte per pixel: the brightest of the matte's red, green and blue.
fn matte_coverage(rgb: &[u8]) -> Vec<u8> {
    rgb.as_chunks::<3>()
        .0
        .iter()
        .map(|[r, g, b]| (*r).max(*g).max(*b))
        .collect()
}
/// Applies the matte to straight RGBA and converts it to tiny-skia's premultiplied pixels.
fn premultiplied(mut rgba: Vec<u8>, matte: Option<&[u8]>, size: (u32, u32)) -> Option<Pixmap> {
    for (i, px) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let coverage = matte.and_then(|m| m.get(i)).copied().unwrap_or(255) as u32;
        let alpha = px[3] as u32 * coverage / 255;
        px[3] = alpha as u8;
        for channel in &mut px[..3] {
            *channel = (*channel as u32 * alpha / 255) as u8;
        }
    }
    Pixmap::from_vec(rgba, IntSize::from_wh(size.0, size.1)?)
}

impl MediaDecoder {
    pub fn new(settings: MediaSettings) -> Self {
        Self {
            settings,
            windows: HashMap::new(),
        }
    }

    fn window_len(&self, size: (u32, u32), still: bool) -> usize {
        if still {
            return 1;
        }
        // Straight RGBA color plus the RGB matte as decoded.
        let per_frame = (size.0 * size.1) as usize * 7;
        self.settings
            .window_frames
            .clamp(1, (WINDOW_BYTES / per_frame.max(1)).max(1))
    }

    fn load(&mut self, request: &FrameRequest<'_>, first: i64) -> Result<(), String> {
        let still = is_still(&request.video);
        let mut job = DecodeJob {
            path: &request.video,
            first: if still { 0 } else { first },
            frames: self.window_len(request.size, still),
            fps: request.fps,
            size: request.size,
            matte: false,
        };
        let colors = decode(&self.settings, &job)?;
        let mattes = match &request.alpha {
            Some(path) => {
                job.path = path;
                job.matte = true;
                job.frames = colors.len().max(1);
                decode(&self.settings, &job)?
            }
            None => vec![],
        };
        let frames = colors
            .into_iter()
            .enumerate()
            .filter_map(|(i, rgba)| {
                let matte = mattes.get(i).or(mattes.last()).map(Vec::as_slice);
                premultiplied(rgba, matte, request.size)
            })
            .collect::<Vec<_>>();
        if !frames.is_empty() || !self.windows.contains_key(&request.layer_index) {
            let first = if still { i64::MIN / 2 } else { job.first };
            let window = Window {
                first,
                size: request.size,
                frames,
            };
            self.windows.insert(request.layer_index, window);
        }
        Ok(())
    }

    /// The frame for a media layer, or `None` when the source has no decodable frame.
    pub fn frame(&mut self, request: &FrameRequest<'_>) -> Result<Option<&Pixmap>, String> {
        let index = source_frame(request.layer, request.local, request.fps);
        let still = is_still(&request.video);
        let cached = self.windows.get(&request.layer_index).is_some_and(|w| {
            w.size == request.size
                && (still || (index >= w.first && index < w.first + w.frames.len() as i64))
        });
        if !cached {
            self.load(request, index)?;
        }
        Ok(self.windows.get(&request.layer_index).and_then(|w| {
            let offset = if still {
                0
            } else {
                (index - w.first).max(0) as usize
            };
            w.frames.get(offset).or(w.frames.last())
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeks_before_or_after_the_input_and_reads_mattes_by_brightest_channel() {
        let job = DecodeJob {
            path: Path::new("clip.mp4"),
            first: 50,
            frames: 2,
            fps: 25.,
            size: (8, 4),
            matte: true,
        };
        let position = |args: &[String], flag: &str| args.iter().position(|a| a == flag);
        let fast = decode_args(&job, Seek::Input);
        assert!(position(&fast, "-ss") < position(&fast, "-i"));
        assert!(fast.contains(&"rgb24".to_string()));
        let exact = decode_args(&job, Seek::Output);
        assert!(position(&exact, "-ss") > position(&exact, "-i"));
        assert_eq!(exact[position(&exact, "-ss").unwrap() + 1], "2");
        let still = decode_args(
            &DecodeJob {
                path: Path::new("logo.png"),
                ..job
            },
            Seek::Output,
        );
        assert!(position(&still, "-ss").is_none());
        assert_eq!(
            matte_coverage(&[0, 255, 0, 128, 128, 128, 0, 0, 0]),
            vec![255, 128, 0]
        );
    }
}
