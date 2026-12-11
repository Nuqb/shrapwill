//! Encodes the bounded intervals of an export. Neighbouring short intervals share one
//! command, because starting a process, its decoders and an encoder can take longer than
//! drawing a few frames. Several commands run at once: one alone leaves most processor
//! cores idle.
use super::*;
use std::{
    cell::Cell,
    collections::{HashMap, VecDeque},
    path::PathBuf,
    sync::{atomic::AtomicBool, Arc, Mutex},
    thread::{self, ScopedJoinHandle},
    time::Duration,
};

/// What every interval of one export shares.
pub(super) struct Export<'a> {
    pub ffmpeg: &'a Path,
    pub project: &'a Project,
    pub plan: &'a RenderPlan,
    pub settings: &'a ExportSettings,
    /// Prepared audio by clip id (`audio::prepare`).
    pub audio: &'a HashMap<String, PathBuf>,
    /// The export's working folder; each interval gets its own folder inside it.
    pub directory: &'a Path,
}

/// Neighbouring intervals encoded by one command into one file.
struct Batch {
    part: usize,
    windows: Vec<[i64; 2]>,
    duration: f64,
}

/// A batch ready to encode.
struct Command {
    args: Vec<String>,
    /// Working files the encoder reads, removed once it is done.
    directory: PathBuf,
}

type Encoder<'scope> = ScopedJoinHandle<'scope, Result<(), String>>;

/// Encoders running at once. Each already uses several threads, so a few keep a
/// multi-core processor busy while memory stays bounded.
fn parallel_encoders() -> usize {
    thread::available_parallelism().map_or(1, |cores| (cores.get() / 4).clamp(1, 5))
}

/// Seconds of video one command may hold, like the longest single interval.
const BATCH_SECONDS: f64 = 15.;
/// Total `interval::weight` one command may hold. Every input of every interval stays open
/// meanwhile.
const BATCH_WEIGHT: usize = 8;

/// Joins neighbouring intervals into batches within the limits above.
fn batches(export: &Export<'_>, boundaries: &[i64]) -> Vec<Batch> {
    let fps = &export.project.fps;
    let mut batches: Vec<Batch> = vec![];
    let mut weight = 0;
    for pair in boundaries.windows(2).filter(|pair| pair[1] > pair[0]) {
        let window = [pair[0], pair[1]];
        let duration = fps.seconds(window[1] - window[0]);
        let added = interval::weight(export, window);
        match batches.last_mut() {
            Some(batch)
                if weight + added <= BATCH_WEIGHT
                    && batch.duration + duration <= BATCH_SECONDS + 1e-6 =>
            {
                batch.windows.push(window);
                batch.duration += duration;
                weight += added;
            }
            _ => {
                batches.push(Batch {
                    part: batches.len(),
                    windows: vec![window],
                    duration,
                });
                weight = added;
            }
        }
    }
    batches
}

/// Encodes the intervals between `boundaries` and returns their concat list, in order.
/// Progress covers the first three quarters of the export.
pub(super) fn encode(
    export: &Export<'_>,
    boundaries: &[i64],
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<String, String> {
    let batches = batches(export, boundaries);
    let durations: Vec<f64> = batches.iter().map(|batch| batch.duration).collect();
    // Stops every running encoder when one fails or the export is cancelled.
    let stop: Cancel = Arc::new(AtomicBool::new(false));
    let fractions = Mutex::new(vec![0.; batches.len()]);
    let watch = Watch {
        cancel,
        fractions: &fractions,
        durations: &durations,
        progress,
        reported: Cell::new(-1.),
    };
    thread::scope(|scope| {
        let mut running = VecDeque::new();
        let outcome = (|| {
            for batch in &batches {
                watch.settle(&mut running, parallel_encoders() - 1)?;
                let (stop, fractions) = (&stop, &fractions);
                running.push_back(scope.spawn(move || run(export, batch, stop, fractions)));
            }
            watch.settle(&mut running, 0)
        })();
        if outcome.is_err() {
            stop.store(true, Ordering::Relaxed);
            for encoder in running {
                let _ = encoder.join();
            }
        }
        outcome
    })?;
    Ok(batches
        .iter()
        .map(|batch| concat_entry(&batch.file(export), batch.duration))
        .collect())
}

impl Batch {
    fn file(&self, export: &Export<'_>) -> PathBuf {
        export
            .directory
            .join(format!("segment-{:05}.mkv", self.part))
    }
}

fn concat_entry(file: &Path, duration: f64) -> String {
    format!(
        "file '{}'\nduration {duration:.12}\n",
        media::clean_path(file)
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "'\\''"),
    )
}

fn run(
    export: &Export<'_>,
    batch: &Batch,
    stop: &Cancel,
    fractions: &Mutex<Vec<f64>>,
) -> Result<(), String> {
    let report = |value: f64| {
        if let Ok(mut fractions) = fractions.lock() {
            fractions[batch.part] = value;
        }
    };
    let command = prepare(export, batch, stop)?;
    let result = media::run_progress(export.ffmpeg, &command.args, stop, batch.duration, &report);
    let _ = fs::remove_dir_all(&command.directory);
    result
}

/// Prepares every interval of `batch` and the command that draws them one after another.
fn prepare(export: &Export<'_>, batch: &Batch, stop: &Cancel) -> Result<Command, String> {
    let directory = export.directory.join(format!("part-{:05}", batch.part));
    let mut args = encoding::global_args();
    let mut graphs = vec![];
    let suffixes: Vec<String> = match batch.windows.len() {
        1 => vec![String::new()],
        count => (0..count).map(|i| format!("-{i}")).collect(),
    };
    for (i, (window, suffix)) in batch.windows.iter().zip(&suffixes).enumerate() {
        let first_input = args.iter().filter(|arg| *arg == "-i").count();
        let prepared = interval::prepare(
            export,
            *window,
            &directory.join(i.to_string()),
            (first_input, suffix),
            stop,
        )?;
        args.extend(prepared.inputs);
        graphs.push(prepared.graph);
    }
    let picture = export.settings.kind() != media::ExportKind::Audio;
    graphs.extend(join(&suffixes, picture.then_some(&export.project.fps)));
    let script = directory.join("filters.txt");
    fs::write(&script, graphs.join(";\n")).map_err(|e| e.to_string())?;
    args.extend(encoding::output_args(
        export.settings,
        &encoding::SegmentOutput {
            script: &script,
            file: &batch.file(export),
            fps: export.project.fps.fps(),
        },
    ));
    Ok(Command { args, directory })
}

/// The filters playing a batch's intervals in order as `[aout]` and, given the frame rate
/// of a picture, `[vout]`. Sound and picture are joined apart: joined together, `concat`
/// fills the sound with silence wherever rounded frame times make the picture look longer.
/// Every interval has its exact number of frames, so frames are timed by counting them.
fn join(suffixes: &[String], picture: Option<&crate::FrameRate>) -> Vec<String> {
    if suffixes.len() < 2 {
        return vec![];
    }
    let count = suffixes.len();
    let inputs = |stream: &str| -> String {
        let labels = suffixes.iter().map(|suffix| format!("[{stream}{suffix}]"));
        labels.collect()
    };
    let mut filters = vec![format!("{}concat=n={count}:v=0:a=1[aout]", inputs("aout"))];
    filters.extend(picture.map(|fps| {
        format!(
            "{}concat=n={count}:v=1:a=0,settb={}/{},setpts=N[vout]",
            inputs("vout"),
            fps.den,
            fps.num
        )
    }));
    filters
}

/// Waits for encoders and reports combined progress on the exporting thread.
struct Watch<'a> {
    cancel: &'a Cancel,
    fractions: &'a Mutex<Vec<f64>>,
    durations: &'a [f64],
    progress: &'a dyn Fn(f64),
    reported: Cell<f64>,
}

impl Watch<'_> {
    /// Returns once at most `room` encoders are running, or with the first failure.
    fn settle(&self, running: &mut VecDeque<Encoder<'_>>, room: usize) -> Result<(), String> {
        loop {
            while let Some(index) = running.iter().position(|encoder| encoder.is_finished()) {
                let encoder = running.remove(index).expect("finished encoder");
                encoder
                    .join()
                    .map_err(|_| "The video encoder stopped unexpectedly.".to_string())??;
            }
            self.report();
            if running.len() <= room {
                return Ok(());
            }
            if self.cancel.load(Ordering::Relaxed) {
                return Err("Cancelled".into());
            }
            thread::sleep(Duration::from_millis(40));
        }
    }

    fn report(&self) {
        let Ok(fractions) = self.fractions.lock() else {
            return;
        };
        let done: f64 = fractions
            .iter()
            .zip(self.durations)
            .map(|(f, d)| f * d)
            .sum();
        drop(fractions);
        let total: f64 = self.durations.iter().sum();
        let value = done / total.max(1e-9) * 0.75;
        // Interface updates only for visible changes.
        if value - self.reported.get() >= 0.001 {
            self.reported.set(value);
            (self.progress)(value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lengths(boundaries: &[i64]) -> Vec<usize> {
        let project = Project::default();
        let plan = plan(&project, false).unwrap();
        let export = Export {
            ffmpeg: Path::new("ffmpeg"),
            project: &project,
            plan: &plan,
            settings: &ExportSettings::default(),
            audio: &HashMap::new(),
            directory: Path::new("."),
        };
        let batches = batches(&export, boundaries);
        assert!(batches.iter().enumerate().all(|(i, b)| b.part == i));
        batches.iter().map(|batch| batch.windows.len()).collect()
    }

    #[test]
    fn short_neighbours_share_a_command_within_the_limits() {
        let short: Vec<i64> = (0..=20).map(|i| i * 5).collect();
        assert_eq!(lengths(&short), [8, 8, 4]);
        // Full-length intervals stay on their own, and empty ones disappear.
        let second = Project::default().fps.frames(1.);
        assert_eq!(lengths(&[0, 15 * second, 15 * second, 30 * second]), [1, 1]);
        assert_eq!(lengths(&[0, 10 * second, 12 * second, 20 * second]), [2, 1]);
    }

    #[test]
    fn one_interval_needs_no_joining() {
        let fps = crate::FrameRate {
            num: 30000,
            den: 1001,
        };
        assert!(join(&[String::new()], Some(&fps)).is_empty());
        let pair = ["-0".to_string(), "-1".to_string()];
        let sound = "[aout-0][aout-1]concat=n=2:v=0:a=1[aout]";
        assert_eq!(join(&pair, None), [sound]);
        assert_eq!(
            join(&pair, Some(&fps)),
            [
                sound,
                "[vout-0][vout-1]concat=n=2:v=1:a=0,settb=1001/30000,setpts=N[vout]"
            ]
        );
    }
}
