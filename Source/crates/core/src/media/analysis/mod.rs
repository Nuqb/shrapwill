//! Timeline artwork: filmstrip chunks and waveform segments decoded in
//! parallel, published as each piece finishes so the timeline fills in live.
use super::*;
use crate::{Filmstrip, MEDIA_ANALYSIS_VERSION};
use std::{
    sync::{atomic::AtomicUsize, mpsc, Mutex},
    time::Instant,
};

mod filmstrip;
mod mp4_index;
mod waveform;

/// Concurrent media-tool processes for one asset's artwork.
const MAX_WORKERS: usize = 6;
/// Audio chunks closer together than this are read as one stream of the file.
const DENSE_AUDIO_BYTES: u64 = 1024 * 1024;
/// Minimum spacing of partial updates, so the editor is not flooded.
const PARTIAL_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Clone, Copy)]
enum Task {
    Strip(usize),
    Wave(usize),
}
enum Piece {
    Strip(usize, PathBuf),
    Wave(usize, Vec<f32>),
}

/// What remains to decode for an asset, with cached pieces already applied.
struct Work {
    strip: Option<filmstrip::StripPlan>,
    /// Keyframe positions of long MP4/MOV footage, read once per asset.
    keys: Option<std::sync::Arc<mp4_index::KeyframeIndex>>,
    wave: Option<waveform::WavePlan>,
    /// Held by each waveform segment on drives that seek, where segments
    /// reading different parts of the file at once thrash the disk.
    wave_turn: Option<Mutex<()>>,
    wave_cache: PathBuf,
    tasks: Vec<Task>,
}

/// The movie header of an MP4/MOV file, read once for filmstrip and waveform planning.
fn movie_index(a: &MediaAsset) -> Option<mp4_index::Movie> {
    let path = Path::new(&a.path);
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    ["mp4", "m4v", "mov", "m4a"]
        .contains(&extension.as_str())
        .then(|| mp4_index::read_movie(path))
        .flatten()
}

/// Whether waveform segments should take turns reading. On a seeking drive,
/// densely interleaved audio means each segment streams its whole part of the
/// file, and several at once thrash the disk. Sparse audio chunks cost a seek
/// each anyway, and overlapping requests let the drive order them.
fn waveform_takes_turns(a: &MediaAsset, movie: Option<&mp4_index::Movie>) -> bool {
    let dense = movie
        .and_then(|movie| movie.audio_chunk_spacing)
        .is_none_or(|spacing| spacing < DENSE_AUDIO_BYTES);
    dense && !super::solid_state(Path::new(&a.path))
}

fn wave_cache(dir: &Path) -> PathBuf {
    dir.join("waveform-v3.json")
}

fn cached_waveform(path: &Path) -> Option<Vec<f32>> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice::<Vec<f32>>(&bytes)
        .ok()
        .filter(|peaks| !peaks.is_empty())
}

/// Sets up the asset's artwork from the cache and lists the missing pieces.
/// The filmstrip goes first: it reads a few scattered keyframes and finishes
/// in seconds, while the waveform reads the whole audio track.
fn plan_work(dir: &Path, a: &mut MediaAsset) -> Work {
    let strip = filmstrip::plan(a);
    a.analysis.filmstrip = strip.as_ref().map(|plan| Filmstrip {
        chunks: (0..plan.chunks)
            .map(|i| filmstrip::chunk_path(dir, plan, i))
            .map(|path| path.is_file().then(|| path.to_string_lossy().into_owned()))
            .map(Option::unwrap_or_default)
            .collect(),
        frames: plan.frames,
        chunk_frames: filmstrip::CHUNK_FRAMES,
        tile_width: plan.tile.0,
        tile_height: plan.tile.1,
    });
    let strip_tasks: Vec<Task> = a
        .analysis
        .filmstrip
        .iter()
        .flat_map(|strip| strip.chunks.iter().enumerate())
        .filter(|(_, path)| path.is_empty())
        .map(|(i, _)| Task::Strip(i))
        .collect();
    let wave_cache = wave_cache(dir);
    let mut wave = None;
    if a.has_audio {
        if let Some(peaks) = cached_waveform(&wave_cache) {
            a.waveform = peaks.into();
        } else {
            let plan = waveform::plan(a.duration);
            a.waveform = vec![0.; plan.buckets].into();
            wave = Some(plan);
        }
    }
    let mut movie = (!strip_tasks.is_empty() || wave.is_some())
        .then(|| movie_index(a))
        .flatten();
    let keys = movie
        .as_mut()
        .filter(|_| !strip_tasks.is_empty())
        .and_then(|movie| filmstrip::keyframe_index(a, movie.video.take()));
    let wave_turn =
        (wave.is_some() && waveform_takes_turns(a, movie.as_ref())).then(Mutex::default);
    let wave_tasks = (0..wave.map_or(0, |plan| plan.segments)).map(Task::Wave);
    Work {
        strip,
        keys,
        wave,
        wave_turn,
        wave_cache,
        tasks: strip_tasks.into_iter().chain(wave_tasks).collect(),
    }
}

fn run_task(
    ffmpeg: &Path,
    dir: &Path,
    source: &MediaAsset,
    work: &Work,
    task: Task,
    cancel: &Cancel,
) -> Result<Piece, String> {
    match task {
        Task::Strip(i) => {
            let plan = work.strip.as_ref().expect("filmstrip task without a plan");
            let strip = filmstrip::Strip {
                ffmpeg,
                dir,
                asset: source,
                plan,
                keys: work.keys.as_ref(),
                cancel,
            };
            filmstrip::chunk(&strip, i).map(|path| Piece::Strip(i, path))
        }
        Task::Wave(i) => {
            let plan = work.wave.expect("waveform task without a plan");
            let _turn = work
                .wave_turn
                .as_ref()
                .map(|turn| turn.lock().unwrap_or_else(|e| e.into_inner()));
            if cancel.load(Ordering::Relaxed) {
                return Err("Cancelled".into());
            }
            waveform::segment(ffmpeg, source, plan, i, cancel).map(|peaks| Piece::Wave(i, peaks))
        }
    }
}

fn apply(a: &mut MediaAsset, work: &Work, piece: Piece) {
    match piece {
        Piece::Strip(i, path) => {
            if let Some(strip) = a.analysis.filmstrip.as_mut() {
                strip.chunks[i] = path.to_string_lossy().into_owned();
            }
        }
        Piece::Wave(i, peaks) => {
            let plan = work.wave.expect("waveform piece without a plan");
            let mut all = a.waveform.to_vec();
            all[waveform::segment_buckets(plan, i)].copy_from_slice(&peaks);
            a.waveform = all.into();
        }
    }
}

fn workers(tasks: usize) -> usize {
    let cores = thread::available_parallelism().map_or(2, |n| n.get());
    (cores / 2).clamp(1, MAX_WORKERS).min(tasks)
}

/// Builds the filmstrip and waveform, calling `partial` with the asset as
/// pieces arrive. A filmstrip chunk that cannot be decoded shows the poster
/// instead; a waveform failure fails the preparation.
pub(super) fn timeline_artwork(
    job: &Preparation,
    dir: &Path,
    a: &mut MediaAsset,
    progress_start: f64,
) -> Result<(), String> {
    let (ffmpeg, cancel) = (job.ffmpeg, job.cancel);
    let work = plan_work(dir, a);
    if !work.tasks.is_empty() {
        (job.partial)(a);
        let source = a.clone();
        let next = AtomicUsize::new(0);
        let (sender, receiver) = mpsc::channel();
        let mut failure = None;
        thread::scope(|scope| {
            for _ in 0..workers(work.tasks.len()) {
                let sender = sender.clone();
                let (work, source, next) = (&work, &source, &next);
                scope.spawn(move || loop {
                    let index = next.fetch_add(1, Ordering::Relaxed);
                    let Some(&task) = work.tasks.get(index) else {
                        break;
                    };
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    let result = run_task(ffmpeg, dir, source, work, task, cancel);
                    if sender.send((task, result)).is_err() {
                        break;
                    }
                });
            }
            drop(sender);
            let mut published = Instant::now();
            for (index, (task, result)) in receiver.into_iter().enumerate() {
                match result {
                    Ok(piece) => apply(a, &work, piece),
                    // The poster stands in for an undecodable filmstrip chunk.
                    Err(_) if matches!(task, Task::Strip(_)) && !cancel.load(Ordering::Relaxed) => {
                    }
                    Err(error) => {
                        failure.get_or_insert(error);
                    }
                }
                if published.elapsed() >= PARTIAL_INTERVAL {
                    (job.partial)(a);
                    let done = (index + 1) as f64 / work.tasks.len() as f64;
                    (job.progress)(progress_start + (1. - progress_start) * done);
                    published = Instant::now();
                }
            }
        });
        if cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
        if let Some(error) = failure {
            return Err(error);
        }
        if work.wave.is_some() {
            let _ = fs::write(
                &work.wave_cache,
                serde_json::to_vec(&a.waveform[..]).unwrap(),
            );
        }
    }
    a.analysis.version = MEDIA_ANALYSIS_VERSION;
    Ok(())
}
