//! Times words against the speech found in the audio, and times the finished captions.
//!
//! Every transcription provider produces [`Word`]s. Their times are snapped to the speech
//! ranges found by speaker analysis, so a caption never stays on screen through silence.
//! Captions are built once for the whole job, after every window has been heard and the
//! speakers are known.

use super::{
    analysis::{Line, Window},
    phrases::{self, Caption, Spoken},
    speakers::Speakers,
};
use cutline_core::FrameRate;

/// Extra time a word may extend past the speech range it belongs to.
const SPEECH_MARGIN: f64 = 0.1;
/// How long a caption stays visible after its last word.
const HOLD: f64 = 0.2;
/// How early a caption appears before its first word, so it is never late.
const LEAD: f64 = 0.1;
/// A caption stays up at least this long when nothing follows it sooner.
const SHORTEST: f64 = 0.8;

/// A timed word. Times are in seconds relative to the analysed audio.
/// `text` keeps its leading space when the word is separated from the previous one.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Word {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

/// A speech range from speaker analysis, in seconds relative to the analysed audio.
/// `speaker` is the window's own number until [`Speakers`] gives the turn a number of its own.
#[derive(Clone, Debug)]
pub(super) struct Turn {
    pub start: f64,
    pub end: f64,
    pub speaker: usize,
}

/// What was heard in one window, in seconds from the start of the timeline.
pub(super) struct Heard {
    pub words: Vec<Word>,
    pub turns: Vec<Turn>,
}

/// The words that belong to a window, snapped to its speech, with its turns.
pub(super) fn heard(
    words: Vec<Word>,
    turns: Vec<Turn>,
    window: &Window,
    rate: &FrameRate,
) -> Heard {
    let inside = |word: &Word| {
        let midpoint = window.audio_start + rate.frames((word.start + word.end) / 2.);
        midpoint >= window.start && midpoint < window.end
    };
    let offset = rate.seconds(window.audio_start);
    let shifted = |seconds: f64| seconds + offset;
    let words = words
        .into_iter()
        .filter(|word| !word.text.trim().is_empty())
        .map(|word| snap(word, &turns))
        .filter(inside)
        .map(|word| Word {
            start: shifted(word.start),
            end: shifted(word.end),
            text: word.text,
        })
        .collect();
    Heard {
        words,
        turns: on_timeline(turns, window, rate),
    }
}

/// Turns timed from the start of a window's audio, timed from the start of the timeline.
pub(super) fn on_timeline(turns: Vec<Turn>, window: &Window, rate: &FrameRate) -> Vec<Turn> {
    let offset = rate.seconds(window.audio_start);
    turns
        .into_iter()
        .map(|turn| Turn {
            start: turn.start + offset,
            end: turn.end + offset,
            speaker: turn.speaker,
        })
        .collect()
}

/// Caption lines for everything heard, once the speakers have been grouped.
pub(super) fn lines(
    heard: Vec<Heard>,
    speakers: &Speakers,
    rate: &FrameRate,
    end: i64,
) -> Vec<Line> {
    let mut words: Vec<Spoken> = Vec::new();
    for window in heard {
        let people = people(&window.turns, speakers);
        words.extend(window.words.into_iter().map(|word| Spoken {
            speaker: speaker_of(&people, &word),
            word,
        }));
    }
    words.sort_by(|a, b| a.word.start.total_cmp(&b.word.start));
    let mut captions = phrases::captions(words);
    hold(&mut captions);
    let mut lines: Vec<Line> = captions
        .into_iter()
        .map(|caption| line(caption, rate, end))
        .collect();
    separate(&mut lines);
    lines
}

/// The turns whose speaker is known, with the person in place of the turn's number.
fn people(turns: &[Turn], speakers: &Speakers) -> Vec<Turn> {
    turns
        .iter()
        .filter_map(|turn| {
            Some(Turn {
                speaker: speakers.person(turn.speaker)?,
                ..turn.clone()
            })
        })
        .collect()
}

/// Moves a word into the speech range it overlaps most, and limits its length.
fn snap(mut word: Word, turns: &[Turn]) -> Word {
    word.end = word.end.max(word.start);
    let overlap = |turn: &&Turn| word.end.min(turn.end) - word.start.max(turn.start);
    let best = turns
        .iter()
        .filter(|turn| {
            overlap(turn) > 0.
                || (word.start == word.end && turn.start <= word.start && word.start <= turn.end)
        })
        .max_by(|a, b| overlap(a).total_cmp(&overlap(b)));
    if let Some(turn) = best {
        word.start = word.start.max(turn.start - SPEECH_MARGIN);
        word.end = word.end.min(turn.end + SPEECH_MARGIN).max(word.start);
    }
    let longest = 1.5 + 0.05 * word.text.trim().chars().count() as f64;
    if word.end - word.start > longest {
        word.end = word.start + longest;
    }
    word
}

/// Who spoke during most of a word. Where two people talk at once, the one heard for
/// longer has it; a word outside every turn is left for its sentence to decide.
fn speaker_of(people: &[Turn], word: &Word) -> Option<usize> {
    let (from, to) = (
        word.start - SPEECH_MARGIN / 2.,
        word.end + SPEECH_MARGIN / 2.,
    );
    let mut heard: Vec<(usize, f64)> = Vec::new();
    for turn in people {
        let overlap = to.min(turn.end) - from.max(turn.start);
        if overlap <= 0. {
            continue;
        }
        match heard
            .iter_mut()
            .find(|(speaker, _)| *speaker == turn.speaker)
        {
            Some((_, seconds)) => *seconds += overlap,
            None => heard.push((turn.speaker, overlap)),
        }
    }
    heard
        .into_iter()
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(speaker, _)| speaker)
}

/// Shows each caption just before its first word and keeps it up briefly after its last,
/// without reaching the captions around it.
fn hold(captions: &mut [Caption]) {
    for index in 0..captions.len() {
        let previous = index.checked_sub(1).map(|i| captions[i].end);
        let caption = &mut captions[index];
        let early = (caption.start - LEAD).max(0.);
        caption.start = previous.map_or(early, |previous| early.max(previous.min(caption.start)));
        let next = captions.get(index + 1).map(|next| next.start);
        let caption = &mut captions[index];
        let held = (caption.end + HOLD).max(caption.start + SHORTEST);
        caption.end = next.map_or(held, |next| held.min(next.max(caption.end)));
    }
}

fn line(caption: Caption, rate: &FrameRate, end: i64) -> Line {
    let start = rate.frames(caption.start).clamp(0, (end - 1).max(0));
    Line {
        start,
        end: rate
            .frames(caption.end)
            .clamp(start + 1, end.max(start + 1)),
        speaker: caption.speaker,
        text: caption.text.trim().to_owned(),
    }
}

/// Ends each line where the next begins, so captions never overlap on a track.
fn separate(lines: &mut [Line]) {
    for index in 1..lines.len() {
        let next = lines[index].start.max(lines[index - 1].start + 1);
        lines[index].start = next;
        lines[index].end = lines[index].end.max(next + 1);
        lines[index - 1].end = lines[index - 1].end.min(next);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::speech::speakers::Sample;

    fn word(start: f64, end: f64, text: &str) -> Word {
        Word {
            start,
            end,
            text: text.into(),
        }
    }

    fn turn(start: f64, end: f64, speaker: usize) -> Turn {
        Turn {
            start,
            end,
            speaker,
        }
    }

    fn window(rate: &FrameRate, from: f64, to: f64) -> Window {
        Window {
            audio_start: rate.frames(from),
            start: rate.frames(from),
            end: rate.frames(to),
            final_end: rate.frames(to),
            clean_start: true,
        }
    }

    /// Caption lines for windows of audio, each given as its words, its turns and where it
    /// starts. Each window speaker is a person of their own.
    fn captions(rate: &FrameRate, windows: Vec<(Vec<Word>, Vec<Turn>, f64)>) -> Vec<Line> {
        let mut speakers = Speakers::default();
        let mut end = 0.;
        let heard = windows
            .into_iter()
            .map(|(words, mut turns, from)| {
                let samples = turns.iter().enumerate().map(|(index, turn)| Sample {
                    turn: index,
                    start: turn.start,
                    seconds: 3.,
                    vector: (0..4)
                        .map(|i| f32::from(u8::from(i == turn.speaker)))
                        .collect(),
                });
                let samples = samples.collect();
                speakers.add_window(&mut turns, samples);
                end = from + 10.;
                heard(words, turns, &window(rate, from, end), rate)
            })
            .collect();
        speakers.finish(None);
        let mut lines = lines(heard, &speakers, rate, rate.frames(end));
        speakers.number(&mut lines);
        lines
    }

    fn seconds(rate: &FrameRate, frames: i64) -> f64 {
        rate.seconds(frames)
    }

    #[test]
    fn a_long_pause_starts_a_new_caption_that_begins_with_its_word() {
        let rate = FrameRate::default();
        // The second word's time reaches back into the silence, as Whisper often reports.
        let words = vec![word(0.0, 0.5, " Hello"), word(0.5, 5.5, " world")];
        let turns = vec![turn(0.0, 0.5, 0), turn(5.0, 5.5, 0)];
        let lines = captions(&rate, vec![(words, turns, 0.)]);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Hello");
        // It is held for a moment, but not through the silence.
        assert!(seconds(&rate, lines[0].end) <= SHORTEST + 0.05);
        assert_eq!(lines[1].text, "world");
        // It appears just before the word, which starts at most the margin before its speech.
        assert!(seconds(&rate, lines[1].start) >= 4.75);
    }

    #[test]
    fn a_word_end_is_trimmed_to_the_end_of_its_speech() {
        let rate = FrameRate::default();
        let words = vec![word(1.0, 6.0, " Hi")];
        let lines = captions(&rate, vec![(words, vec![turn(1.0, 1.4, 0)], 0.)]);
        assert_eq!(lines.len(), 1);
        assert!(seconds(&rate, lines[0].end) <= 0.9 + SHORTEST + 0.05);
    }

    #[test]
    fn a_word_without_detected_speech_is_still_limited_in_length() {
        let rate = FrameRate::default();
        let lines = captions(&rate, vec![(vec![word(1.0, 9.0, " quiet")], vec![], 0.)]);
        assert!(seconds(&rate, lines[0].end) < 3.2);
        assert_eq!(lines[0].speaker, None);
    }

    #[test]
    fn a_speaker_change_splits_the_caption() {
        let rate = FrameRate::default();
        let words = vec![word(0.0, 0.4, " Yes."), word(0.5, 0.9, " No.")];
        let turns = vec![turn(0.0, 0.45, 0), turn(0.45, 1.0, 1)];
        let lines = captions(&rate, vec![(words, turns, 0.)]);
        assert_eq!(lines.len(), 2);
        assert_eq!((lines[0].speaker, lines[1].speaker), (Some(0), Some(1)));
        assert!(lines[0].end <= lines[1].start);
    }

    #[test]
    fn a_word_goes_to_whoever_spoke_through_most_of_it() {
        let people = [turn(0., 1.5, 0), turn(1., 2., 1)];
        let at = |start: f64, end: f64| speaker_of(&people, &word(start, end, " x"));
        assert_eq!(at(0.4, 0.6), Some(0));
        // Right at a change of speaker, the word is no longer left unassigned.
        assert_eq!(at(1.45, 1.9), Some(1));
        assert_eq!(at(0.7, 1.2), Some(0));
        assert_eq!(at(3., 3.2), None);
    }

    #[test]
    fn a_sentence_runs_on_across_two_windows_without_overlapping_captions() {
        let rate = FrameRate::default();
        let first = (
            vec![word(8.9, 9.2, " So"), word(9.3, 9.9, " anyway")],
            vec![turn(8.8, 12., 0)],
            0.,
        );
        // The next window's audio begins at ten seconds, where its times count from.
        let second = (
            vec![
                word(0.1, 0.5, " we"),
                word(0.6, 1.0, " left."),
                word(1.1, 1.6, " Bye."),
            ],
            vec![turn(0., 1.7, 0)],
            10.,
        );
        let lines = captions(&rate, vec![first, second]);
        let texts: Vec<_> = lines.iter().map(|line| line.text.as_str()).collect();
        assert_eq!(texts, ["So anyway we left. Bye."]);
        assert!(lines.windows(2).all(|pair| pair[0].end <= pair[1].start));
    }

    #[test]
    fn overlapping_lines_are_separated() {
        let line = |start, end| Line {
            start,
            end,
            speaker: None,
            text: String::new(),
        };
        let mut lines = vec![line(0, 60), line(45, 50), line(45, 90)];
        separate(&mut lines);
        assert!(lines.windows(2).all(|pair| pair[0].end <= pair[1].start));
        assert!(lines.iter().all(|line| line.end > line.start));
    }

    #[test]
    fn a_brief_caption_is_held_long_enough_to_read() {
        let rate = FrameRate::default();
        let words = vec![word(5.0, 5.1, " Three.")];
        let lines = captions(&rate, vec![(words, vec![turn(5.0, 5.1, 0)], 0.)]);
        assert!(seconds(&rate, lines[0].end - lines[0].start) >= SHORTEST);
    }

    #[test]
    fn a_window_keeps_only_the_words_inside_it() {
        let rate = FrameRate::default();
        let words = vec![
            word(0.2, 0.6, " before"),
            word(1.3, 1.8, " inside"),
            word(2.4, 3.0, " after"),
        ];
        let window = Window {
            audio_start: 0,
            start: rate.frames(1.),
            end: rate.frames(2.),
            final_end: rate.frames(3.),
            clean_start: false,
        };
        let heard = heard(words, vec![], &window, &rate);
        assert_eq!(heard.words.len(), 1);
        assert_eq!(heard.words[0].text, " inside");
    }
}
