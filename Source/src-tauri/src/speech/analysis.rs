use super::{
    engine,
    speakers::{Sample, Speakers},
    timing::{self, Heard, Turn},
    transcribe::{self, Piece, Setup},
    wav::Wav,
};
use cutline_core::{media::Cancel, FrameRate};
use serde::Serialize;
use std::path::{Path, PathBuf};

pub(super) const EMBEDDING_MODEL: &str = "eres2net-base-16k-v1";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Line {
    pub start: i64,
    pub end: i64,
    pub speaker: Option<usize>,
    pub text: String,
}

pub(super) fn best_match<T>(
    candidates: impl Iterator<Item = (T, f32)>,
    threshold: f32,
) -> Option<T> {
    let mut ranked: Vec<_> = candidates.filter(|(_, score)| score.is_finite()).collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    let (_, score) = ranked.first()?;
    if *score < threshold || ranked.get(1).is_some_and(|second| *score - second.1 < 0.08) {
        return None;
    }
    Some(ranked.swap_remove(0).0)
}

pub(super) fn similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() {
        return f32::NAN;
    }
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

pub(super) fn normalize(vector: Vec<f32>) -> Option<Vec<f32>> {
    let norm = similarity(&vector, &vector).sqrt();
    (norm.is_finite() && norm > 0. && vector.len() <= 1024)
        .then(|| vector.into_iter().map(|value| value / norm).collect())
}

/// Reads speaker analysis output: speech turns, and voice samples from some of them.
pub(super) fn diarization(data: &str) -> Result<(Vec<Turn>, Vec<Sample>), String> {
    let mut turns = Vec::new();
    // Where each listed turn ended up, since unusable turns are skipped.
    let mut positions = Vec::new();
    let mut samples = Vec::new();
    let error = || "Invalid offline speaker-analysis output.".to_owned();
    let number = |text: &str| text.parse::<f64>().map_err(|_| error());
    for line in data.lines() {
        let fields: Vec<_> = line.split('\t').collect();
        match fields.as_slice() {
            ["T", speaker, start, end] => {
                let turn = Turn {
                    start: number(start)?,
                    end: number(end)?,
                    speaker: speaker.parse().map_err(|_| error())?,
                };
                let usable =
                    turn.start.is_finite() && turn.end.is_finite() && turn.start < turn.end;
                positions.push(usable.then_some(turns.len()));
                if usable {
                    turns.push(turn);
                }
            }
            ["S", index, start, end, values] => {
                let index: usize = index.parse().map_err(|_| error())?;
                let values = values
                    .split(',')
                    .map(str::parse)
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| error())?;
                let seconds = number(end)? - number(start)?;
                let turn = positions.get(index).copied().flatten();
                if let (Some(turn), Some(vector)) = (turn, normalize(values)) {
                    if seconds.is_finite() && seconds > 0. {
                        samples.push(Sample {
                            turn,
                            start: number(start)?,
                            seconds,
                            vector,
                        });
                    }
                }
            }
            _ => return Err(error()),
        }
    }
    Ok((turns, samples))
}

/// A stretch of the timeline analysed in one go, in frames. The audio begins a little
/// before the window, at `audio_start`, to give the analysis some context.
#[derive(Clone, Copy)]
pub(super) struct Window {
    pub audio_start: i64,
    pub start: i64,
    pub end: i64,
    pub final_end: i64,
    /// Whether the window starts in a pause, so the speech before it is not its own.
    pub clean_start: bool,
}

/// What one window of audio held, and where the next window starts.
pub(super) struct Found {
    pub heard: Heard,
    pub end: i64,
    /// Whether the window ended in a pause rather than partway through speech.
    pub clean_end: bool,
}

/// What a caption job needs to analyse one window of audio.
pub(super) struct Job<'a> {
    /// Folder of the bundled speech programs, which run from there.
    pub directory: &'a Path,
    /// The job's working folder, relative to `directory`.
    pub workspace: &'a str,
    pub cancel: &'a Cancel,
    pub setup: &'a Setup,
}

pub(super) fn analyze(
    job: &Job,
    window: &Window,
    rate: &FrameRate,
    speakers: &mut Speakers,
) -> Result<Found, String> {
    let workspace = job.workspace;
    let wav = format!("{workspace}/window.wav");
    let speaker_file = format!("{workspace}/speakers.tsv");
    engine::run(
        job.directory,
        "speaker-analysis.exe",
        &[&wav, &speaker_file],
        job.cancel,
    )?;
    let (mut turns, samples) =
        diarization(&engine::read_output(&job.directory.join(speaker_file))?)?;
    let (end, clean_end) = cut(window, &turns, rate);
    let window = Window { end, ..*window };
    let recognised = if turns.is_empty() {
        transcribe::Recognised::default()
    } else {
        let pieces = pieces(job, &wav, &own_speech(&turns, &window, clean_end, rate))?;
        transcribe::transcribe(
            &job.setup.engine,
            &transcribe::Request {
                directory: job.directory,
                pieces: &pieces,
                language: job.setup.language.as_deref(),
                cancel: job.cancel,
            },
        )?
    };
    // The speech found here always times the words. Who spoke comes from the service when
    // it tells speakers apart, and from the analysis on this computer otherwise.
    let mut heard = timing::heard(recognised.words, turns.clone(), &window, rate);
    match recognised.voices {
        Some(mut voices) => {
            let samples = on_voices(samples, &voices);
            speakers.add_labelled_window(&mut voices, samples);
            heard.turns = timing::on_timeline(voices, &window, rate);
        }
        None => {
            speakers.add_window(&mut turns, samples);
            heard.turns = timing::on_timeline(turns, &window, rate);
        }
    }
    Ok(Found {
        heard,
        end,
        clean_end,
    })
}

/// A voice sample must lie this much within one speaker's turn to count as theirs.
const SAMPLE_WITHIN: f64 = 0.8;

/// Gives each voice sample to the service's turn it was taken from. Samples that span two
/// of the service's speakers are dropped: they would blur the two voices.
fn on_voices(samples: Vec<Sample>, voices: &[Turn]) -> Vec<Sample> {
    let within = |sample: &Sample, turn: &Turn| {
        let end = sample.start + sample.seconds;
        (end.min(turn.end) - sample.start.max(turn.start)) / sample.seconds
    };
    samples
        .into_iter()
        .filter_map(|sample| {
            let turn = (0..voices.len()).max_by(|a, b| {
                within(&sample, &voices[*a]).total_cmp(&within(&sample, &voices[*b]))
            })?;
            (within(&sample, &voices[turn]) >= SAMPLE_WITHIN).then_some(Sample { turn, ..sample })
        })
        .collect()
}

/// A window may end up to this long before its full length, to end in a pause.
const CUT_SEARCH: f64 = 15.;
/// The shortest pause a window may end in.
const CUT_PAUSE: f64 = 0.3;

/// Where the window ends, and whether that is in a pause. A window that would end partway
/// through speech ends in the longest pause of its last seconds instead, so that no
/// sentence is cut in two and nothing is transcribed twice.
fn cut(window: &Window, turns: &[Turn], rate: &FrameRate) -> (i64, bool) {
    if window.end >= window.final_end {
        return (window.end, true);
    }
    let seconds = |frame: i64| rate.seconds(frame - window.audio_start);
    let end = seconds(window.end);
    let speech = speech_between(turns, 0., f64::INFINITY);
    if !speech.iter().any(|(from, to)| *from < end && end < *to) {
        return (window.end, true);
    }
    let earliest = (end - CUT_SEARCH).max(seconds(window.start));
    let pause = speech
        .windows(2)
        .map(|pair| (pair[0].1, pair[1].0))
        .filter(|(from, to)| to - from >= CUT_PAUSE)
        .filter(|(from, to)| (earliest..end).contains(&((from + to) / 2.)))
        .max_by(|a, b| (a.1 - a.0).total_cmp(&(b.1 - b.0)));
    match pause {
        Some((from, to)) => {
            let middle = window.audio_start + rate.frames((from + to) / 2.);
            (middle.clamp(window.start + 1, window.end), true)
        }
        None => (window.end, false),
    }
}

/// The speech that belongs to the window. Where the window begins or ends in a pause, the
/// speech beyond that pause belongs to its neighbour and is not transcribed again.
fn own_speech(turns: &[Turn], window: &Window, clean_end: bool, rate: &FrameRate) -> Vec<Turn> {
    let seconds = |frame: i64| rate.seconds(frame - window.audio_start);
    let from = if window.clean_start {
        seconds(window.start)
    } else {
        0.
    };
    let to = if clean_end {
        seconds(window.end)
    } else {
        f64::INFINITY
    };
    turns
        .iter()
        .map(|turn| Turn {
            start: turn.start.max(from),
            end: turn.end.min(to),
            speaker: turn.speaker,
        })
        .filter(|turn| turn.end > turn.start)
        .collect()
}

/// Writes the audio to transcribe: the speech stretches when the provider needs them,
/// otherwise the whole window.
fn pieces(job: &Job, wav: &str, turns: &[Turn]) -> Result<Vec<Piece>, String> {
    let engine = &job.setup.engine;
    let whole = Piece {
        path: PathBuf::from(wav),
        offset: 0.,
        speech: speech_between(turns, 0., f64::INFINITY),
    };
    if !engine.splits_by_speech(job.setup.language.as_deref()) {
        return Ok(vec![whole]);
    }
    let audio = Wav::read(&job.directory.join(wav))?;
    // Estimated word times stay closer to the speech in shorter pieces.
    let limit = if engine.knows_word_times() {
        STRETCH_JOIN_LIMIT
    } else {
        ESTIMATED_JOIN_LIMIT
    };
    let stretches = stretches(turns, audio.duration(), limit);
    if stretches.len() <= 1 {
        return Ok(vec![whole]);
    }
    let mut pieces = Vec::with_capacity(stretches.len());
    for (index, (start, end)) in stretches.into_iter().enumerate() {
        engine::check_cancel(job.cancel)?;
        let path = PathBuf::from(format!("{}/piece-{index}.wav", job.workspace));
        audio.write_part(&job.directory.join(&path), start, end)?;
        pieces.push(Piece {
            path,
            offset: start,
            speech: speech_between(turns, start, end),
        });
    }
    Ok(pieces)
}

/// Pauses at least this long separate speech stretches.
const STRETCH_PAUSE: f64 = 1.;
/// Stretches are joined only while they stay this short.
const STRETCH_JOIN_LIMIT: f64 = 30.;
/// The join limit for services whose word times are estimated.
const ESTIMATED_JOIN_LIMIT: f64 = 8.;
const STRETCH_PADDING: f64 = 0.2;

/// Groups speech ranges into stretches separated by pauses, so each stretch can be
/// transcribed in its own language.
fn stretches(turns: &[Turn], duration: f64, limit: f64) -> Vec<(f64, f64)> {
    let mut merged: Vec<(f64, f64)> = Vec::new();
    for (start, end) in speech_between(turns, 0., f64::INFINITY) {
        match merged.last_mut() {
            Some(last) if start - last.1 < STRETCH_PAUSE && end - last.0 <= limit => last.1 = end,
            _ => merged.push((start, end)),
        }
    }
    let gaps: Vec<_> = merged
        .windows(2)
        .map(|pair| pair[1].0 - pair[0].1)
        .collect();
    merged
        .iter()
        .enumerate()
        .map(|(index, (start, end))| {
            let before = index.checked_sub(1).map_or(f64::INFINITY, |i| gaps[i]);
            let after = gaps.get(index).copied().unwrap_or(f64::INFINITY);
            let start = start - STRETCH_PADDING.min(before / 2.);
            let end = end + STRETCH_PADDING.min(after / 2.);
            (start.max(0.), end.min(duration))
        })
        .filter(|(start, end)| end > start)
        .collect()
}

/// The speech between `start` and `end`, with overlapping turns joined, in seconds from `start`.
fn speech_between(turns: &[Turn], start: f64, end: f64) -> Vec<(f64, f64)> {
    let mut ranges: Vec<_> = turns
        .iter()
        .map(|turn| (turn.start.max(start), turn.end.min(end)))
        .filter(|(from, to)| to > from)
        .collect();
    ranges.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut merged: Vec<(f64, f64)> = Vec::new();
    for (from, to) in ranges {
        match merged.last_mut() {
            Some(last) if from <= last.1 => last.1 = last.1.max(to),
            _ => merged.push((from, to)),
        }
    }
    merged
        .into_iter()
        .map(|(from, to)| (from - start, to - start))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uncertain_matches_and_overlapping_speakers_remain_unassigned() {
        assert_eq!(best_match([(1, 0.76), (2, 0.72)].into_iter(), 0.72), None);
        assert_eq!(best_match([(1, 0.99), (2, 0.4)].into_iter(), 0.72), Some(1));
        assert_eq!(best_match([(1, 0.60)].into_iter(), 0.72), None);
    }

    fn turn(start: f64, end: f64) -> Turn {
        Turn {
            start,
            end,
            speaker: 0,
        }
    }

    #[test]
    fn speech_is_grouped_into_stretches_at_long_pauses() {
        let turns = [turn(0.5, 2.), turn(2.4, 3.), turn(6., 8.), turn(7., 9.)];
        let stretches = stretches(&turns, 9.1, STRETCH_JOIN_LIMIT);
        assert_eq!(stretches.len(), 2);
        assert!((stretches[0].0 - 0.3).abs() < 1e-9 && (stretches[0].1 - 3.2).abs() < 1e-9);
        assert!((stretches[1].0 - 5.8).abs() < 1e-9 && (stretches[1].1 - 9.1).abs() < 1e-9);
    }

    #[test]
    fn long_speech_is_not_joined_past_the_limit_and_padding_never_overlaps() {
        let turns = [turn(0., 20.), turn(20.3, 35.)];
        let stretches = stretches(&turns, 40., STRETCH_JOIN_LIMIT);
        assert_eq!(stretches.len(), 2);
        assert!(stretches[0].1 <= stretches[1].0);
    }

    fn window(rate: &FrameRate, clean_start: bool) -> Window {
        Window {
            audio_start: rate.frames(8.),
            start: rate.frames(10.),
            end: rate.frames(70.),
            final_end: rate.frames(200.),
            clean_start,
        }
    }

    #[test]
    fn a_window_ends_in_the_longest_pause_of_its_last_seconds() {
        let rate = FrameRate::default();
        // Seconds from the start of the audio, which begins two seconds before the window.
        let turns = [
            turn(1., 40.),
            turn(40.5, 55.),
            turn(56.5, 60.),
            turn(60.4, 64.),
        ];
        let (end, clean) = cut(&window(&rate, true), &turns, &rate);
        assert!(clean);
        assert_eq!(end, rate.frames(8.) + rate.frames(55.75));
        let own = own_speech(
            &turns,
            &Window {
                end,
                ..window(&rate, true)
            },
            clean,
            &rate,
        );
        assert_eq!(own.len(), 2);
        assert!((own[0].start - 2.).abs() < 1e-9 && (own[1].end - 55.).abs() < 1e-9);
    }

    #[test]
    fn a_window_without_a_pause_keeps_its_length_and_its_overlap() {
        let rate = FrameRate::default();
        let turns = [turn(0.5, 64.)];
        let window = window(&rate, false);
        assert_eq!(cut(&window, &turns, &rate), (window.end, false));
        let own = own_speech(&turns, &window, false, &rate);
        assert!((own[0].start - 0.5).abs() < 1e-9 && (own[0].end - 64.).abs() < 1e-9);
        // Speech that stops before the end leaves the window ending in silence.
        assert_eq!(cut(&window, &[turn(0.5, 30.)], &rate), (window.end, true));
    }

    #[test]
    fn voice_samples_go_to_the_service_turn_they_were_taken_from() {
        let sample = |start: f64, seconds: f64| Sample {
            turn: 0,
            start,
            seconds,
            vector: vec![1.],
        };
        let voices = [turn(0., 4.), turn(4., 9.)];
        let kept = on_voices(
            vec![sample(4.2, 3.), sample(2., 4.), sample(0.5, 2.)],
            &voices,
        );
        // The middle sample spans both speakers, so it is no one's.
        let turns: Vec<_> = kept.iter().map(|sample| sample.turn).collect();
        assert_eq!(turns, [1, 0]);
    }

    #[test]
    fn speech_in_a_piece_is_joined_clipped_and_relative_to_its_start() {
        let turns = [turn(1., 3.), turn(2., 4.), turn(6., 9.)];
        assert_eq!(speech_between(&turns, 2., 8.), vec![(0., 2.), (4., 6.)]);
    }
}
