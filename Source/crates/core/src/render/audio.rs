use super::*;
use std::collections::HashMap;

pub(super) struct Input {
    pub audio_index: usize,
    pub trim: String,
    pub start: i64,
    /// Length of the interval (`samples`).
    pub samples: i64,
}

/// Samples per second of every export's sound.
const SAMPLE_RATE: i128 = 48_000;

/// Samples covering the frames of `window`. Each edge is rounded on the timeline itself, so
/// intervals played one after another never drift.
pub(super) fn samples(fps: &crate::FrameRate, window: [i64; 2]) -> i64 {
    let [from, to] = window.map(|frame| {
        let (num, den) = (i128::from(fps.num), i128::from(fps.den));
        (i128::from(frame) * SAMPLE_RATE * den + num / 2).div_euclid(num)
    });
    (to - from) as i64
}

pub(super) fn chain(plan: &RenderPlan, rc: &RenderClip, input: Input) -> String {
    let Input {
        audio_index,
        trim,
        start,
        samples,
    } = input;
    let c = &rc.clip;
    let cp = &c.props;
    let p = plan;
    let local = p.fps.seconds(start - c.start);
    let fi = p.fps.seconds(cp.fade_in.min(c.duration));
    let fo = p.fps.seconds(cp.fade_out.min(c.duration));
    let full = p.fps.seconds(c.duration);
    // Keyed volume is evaluated per audio frame in clip-local seconds.
    let keyed_gain = cp
        .keyframes
        .as_ref()
        .and_then(|k| super::animation::keyed(&k.gain_db, 1., &format!("t+{local}")));
    let gain = match keyed_gain {
        Some(db) => format!("volume='pow(10,({db})/20)':eval=frame"),
        None => format!("volume={}dB", cp.gain_db),
    };
    let mut chain = format!("[{audio_index}:a]{trim}asetpts=PTS-STARTPTS,aresample=48000,{gain}");
    // Evaluate fades in source-clip time, retaining their envelope when a render interval starts midway through a clip.
    if fi > 0. || fo > 0. {
        let mut envelope = "1".to_string();
        if fi > 0. {
            envelope.push_str(&format!("*min(1,max(0,(t+{local})/{fi}))"));
        }
        if fo > 0. {
            envelope.push_str(&format!("*min(1,max(0,({full}-t-{local})/{fo}))"));
        }
        chain.push_str(&format!(",volume='{envelope}':eval=frame"));
    }
    let duck = duck_envelope(plan, c, start);
    if duck != "1" {
        chain.push_str(&format!(",volume='{duck}':eval=frame"));
    }
    chain.push_str(&format!(",apad,atrim=end_sample={samples}"));
    chain
}

/// Which sounds to prepare before the intervals of an export read them.
pub(super) struct Preparation<'a> {
    pub ffmpeg: &'a Path,
    pub plan: &'a RenderPlan,
    pub cache: &'a Path,
    pub cancel: &'a Cancel,
    pub frames: &'a std::ops::Range<i64>,
    /// Intervals are played one after another, so every jump into a sound must be exact.
    pub joined: bool,
}

/// Sounds prepared at once. Each one is a short command with few threads.
const PREPARED_AT_ONCE: usize = 4;

/// Writes the sound of every clip that cannot be read straight from its source, by clip id.
pub(super) fn prepare(
    request: &Preparation<'_>,
) -> Result<HashMap<String, std::path::PathBuf>, String> {
    let clips: Vec<_> = request
        .plan
        .clips
        .iter()
        .filter(|rc| request.includes(rc))
        .collect();
    let mut sources = HashMap::new();
    for group in clips.chunks(PREPARED_AT_ONCE) {
        let results: Vec<_> = std::thread::scope(|scope| {
            let running: Vec<_> = group
                .iter()
                .map(|rc| scope.spawn(|| request.write(rc)))
                .collect();
            running.into_iter().map(|thread| thread.join()).collect()
        });
        for (rc, result) in group.iter().zip(results) {
            let result = result.map_err(|_| "Preparing a sound stopped unexpectedly.")?;
            match result {
                Ok(path) => {
                    sources.insert(rc.clip.id.clone(), path);
                }
                // Without effects the sound can still be read from its source.
                Err(_) if !processed(rc) && !request.cancel.load(Ordering::Relaxed) => {}
                Err(error) => return Err(error),
            }
        }
    }
    Ok(sources)
}

fn processed(rc: &RenderClip) -> bool {
    rc.clip.props.audio.needs_processing()
}

/// Files FFmpeg starts reading at exactly the sample asked for. Others lose or shift some
/// sound at every jump: MP3, and anything in Matroska, WebM or AVI (see `media::audio::span`).
const EXACT: [&str; 10] = [
    "mp4", "m4a", "m4v", "mov", "wav", "flac", "ogg", "opus", "aac", "ts",
];

fn jumps_exactly(source: &str) -> bool {
    Path::new(source).extension().is_some_and(|extension| {
        EXACT
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known))
    })
}

impl Preparation<'_> {
    fn includes(&self, rc: &RenderClip) -> bool {
        let (start, end) = (rc.clip.start, rc.clip.start + rc.clip.duration);
        let exported = start < self.frames.end && end > self.frames.start;
        // Footage blur replaces the source with a Matroska copy.
        let exact = jumps_exactly(&rc.source) && !rc.clip.props.video.footage_blur_enabled;
        rc.audible && exported && (processed(rc) || self.joined && !exact)
    }

    fn write(&self, rc: &RenderClip) -> Result<std::path::PathBuf, String> {
        media::audio::prepare(media::audio::AudioRequest {
            ffmpeg: self.ffmpeg,
            source: Path::new(&rc.source),
            source_in: rc.clip.source_in,
            duration: self.plan.fps.seconds(rc.clip.duration),
            settings: &rc.clip.props.audio,
            cache: self.cache,
            cancel: self.cancel,
        })
    }
}

pub(super) fn inputs(
    args: &mut Vec<String>,
    sources: &HashMap<String, std::path::PathBuf>,
    active: &[&RenderClip],
    timing: (&Project, i64, usize),
) -> HashMap<String, usize> {
    let (p, start, mut index) = timing;
    let mut indices = HashMap::new();
    for rc in active {
        if let Some(path) = sources.get(&rc.clip.id) {
            args.extend(media::strings(&[
                "-threads",
                "2",
                "-ss",
                &p.fps.seconds(start - rc.clip.start).to_string(),
                "-i",
                &path.to_string_lossy(),
            ]));
            indices.insert(rc.clip.id.clone(), index);
            index += 1;
        }
    }
    indices
}

/// Foreground ducking with a shared adjustable attack/release envelope.
pub(super) fn duck_envelope(plan: &RenderPlan, target: &Clip, start: i64) -> String {
    if target.props.audio.ducking {
        return "1".into();
    }
    let mut expression = "1".to_string();
    for rc in &plan.clips {
        let c = &rc.clip;
        let shifted_start = c.start as f64 + c.props.audio.duck_fade_position * plan.fps.fps();
        let shifted_end = shifted_start + c.duration as f64;
        if !rc.audible
            || !c.props.audio.ducking
            || c.id == target.id
            || (c.link.is_some() && c.link == target.link)
            || shifted_start >= (target.start + target.duration) as f64
            || shifted_end <= target.start as f64
        {
            continue;
        }
        let from = plan.fps.seconds(c.start - start) + c.props.audio.duck_fade_position;
        let to = plan.fps.seconds(c.start + c.duration - start) + c.props.audio.duck_fade_position;
        let amount = 1. - 10_f64.powf(-c.props.audio.duck_amount / 20.);
        let attack = (c.props.audio.duck_fade_duration * c.props.audio.duck_fade_split).max(0.001);
        let release =
            (c.props.audio.duck_fade_duration * (1. - c.props.audio.duck_fade_split)).max(0.001);
        let envelope =
            format!("1-{amount}*max(0,min(1,min((t-({from}))/{attack},(({to})-t)/{release})))");
        expression = format!("min({expression},{envelope})");
    }
    expression
}
