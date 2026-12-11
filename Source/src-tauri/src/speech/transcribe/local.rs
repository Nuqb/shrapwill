//! Local transcription with the bundled whisper.cpp program.

use super::{Piece, Request};
use crate::speech::{engine, timing::Word};
use serde::Deserialize;
use std::path::PathBuf;

/// A Whisper model file and the matching preset for whisper.cpp's word timing.
#[derive(Clone, Debug)]
pub(in crate::speech) struct Model {
    pub path: PathBuf,
    pub timing_preset: &'static str,
}

/// Special Whisper tokens (end of text, timestamps, language tags) start here.
const FIRST_SPECIAL_TOKEN: i32 = 50257;

pub(super) fn transcribe(model: &Model, request: &Request) -> Result<Vec<Word>, String> {
    Ok(transcribe_pieces(model, request)?
        .into_iter()
        .flatten()
        .collect())
}

/// The words heard in each piece, in the order of the pieces.
pub(super) fn transcribe_pieces(
    model: &Model,
    request: &Request,
) -> Result<Vec<Vec<Word>>, String> {
    let outputs: Vec<_> = request
        .pieces
        .iter()
        .enumerate()
        .map(|(index, piece)| piece.path.with_file_name(format!("words-{index}")))
        .collect();
    let args = arguments(model, request, &outputs);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    engine::run(request.directory, "whisper-cli.exe", &args, request.cancel)?;
    let mut words = Vec::with_capacity(request.pieces.len());
    for (piece, output) in request.pieces.iter().zip(outputs) {
        let json = engine::read_output(&request.directory.join(output.with_extension("json")))?;
        words.push(parse(&json, piece)?);
    }
    Ok(words)
}

/// One whisper.cpp run transcribes every piece, so the model loads once.
/// Each piece gets its own language detection.
fn arguments(model: &Model, request: &Request, outputs: &[PathBuf]) -> Vec<String> {
    let threads = std::thread::available_parallelism()
        .map_or(2, |count| (count.get() / 2).clamp(2, 8))
        .to_string();
    let mut args: Vec<String> = [
        "-m",
        &model.path.to_string_lossy(),
        "-l",
        request.language.unwrap_or("auto"),
        "-t",
        &threads,
        "-ojf",
        "-np",
        // whisper.cpp only computes precise word times with flash attention off.
        "-nfa",
        "-dtw",
        model.timing_preset,
    ]
    .map(str::to_owned)
    .to_vec();
    for (piece, output) in request.pieces.iter().zip(outputs) {
        args.extend([
            "-f".into(),
            piece.path.to_string_lossy().into_owned(),
            "-of".into(),
            output.to_string_lossy().into_owned(),
        ]);
    }
    args
}

#[derive(Deserialize)]
struct Transcript {
    transcription: Vec<Segment>,
}

#[derive(Deserialize)]
struct Segment {
    offsets: Times,
    text: String,
    tokens: Vec<Token>,
}

#[derive(Deserialize)]
struct Token {
    offsets: Times,
    text: String,
    id: i32,
    /// When the token ended, in hundredths of a second: whisper.cpp's alignment of the audio
    /// to the text. Negative when it was not computed. The `offsets` are only a rough guess
    /// from token probabilities, and can be most of a second out.
    #[serde(default = "unaligned")]
    t_dtw: f64,
}

fn unaligned() -> f64 {
    -1.
}

/// The aligned end of a token, in seconds from the start of its piece. Punctuation is
/// aligned to the silence after the speech, so it does not count.
fn aligned_end(token: &Token) -> Option<f64> {
    (token.t_dtw >= 0. && token.text.chars().any(char::is_alphanumeric))
        .then_some(token.t_dtw / 100.)
}

/// The token's rough times, or its segment's when they are out of order.
fn rough_times(token: &Token, segment: Times) -> Times {
    let times = token.offsets;
    if times.from < segment.from || times.to < times.from {
        segment
    } else {
        times
    }
}

/// A word with its rough times, and its aligned end when there is one.
struct Heard {
    word: Word,
    aligned: Option<f64>,
}

/// A spoken word rarely takes longer than this: a short base plus time for each character.
const SPOKEN_BASE: f64 = 0.2;
const SPOKEN_PER_CHARACTER: f64 = 0.12;

impl Heard {
    /// The word with its best times. An aligned word ends at its aligned time and starts
    /// where the word before it ended, or later when a pause came between them.
    fn timed(mut self, earliest: f64, previous: &mut Option<f64>) -> Word {
        if let Some(end) = self.aligned {
            let letters = self.word.text.trim().chars().count() as f64;
            let spoken = SPOKEN_BASE + SPOKEN_PER_CHARACTER * letters;
            let start = previous.map_or(end - spoken, |before| before.max(end - spoken));
            self.word.start = start.max(earliest).min(end);
            self.word.end = end;
        }
        *previous = Some(self.word.end);
        self.word
    }
}

#[derive(Deserialize, Clone, Copy)]
struct Times {
    from: i64,
    to: i64,
}

fn parse(json: &str, piece: &Piece) -> Result<Vec<Word>, String> {
    let transcript: Transcript =
        serde_json::from_str(json).map_err(|_| "Invalid offline transcription output.")?;
    let mut words = Vec::new();
    let mut previous = None;
    for segment in transcript.transcription {
        let heard = segment_words(segment, piece.offset);
        words.extend(
            heard
                .into_iter()
                .map(|word| word.timed(piece.offset, &mut previous)),
        );
    }
    Ok(words)
}

/// Joins Whisper's word pieces back into words.
fn segment_words(segment: Segment, offset: f64) -> Vec<Heard> {
    let seconds = |ms: i64| offset + ms as f64 / 1000.;
    let whole = segment.offsets;
    let mut words: Vec<Heard> = Vec::new();
    for token in segment
        .tokens
        .into_iter()
        .filter(|token| token.id < FIRST_SPECIAL_TOKEN && !token.text.is_empty())
    {
        let times = rough_times(&token, whole);
        let aligned = aligned_end(&token).map(|end| offset + end);
        let last = words.last_mut();
        if let Some(heard) = last.filter(|heard| continues(&heard.word, &token.text)) {
            heard.word.end = heard.word.end.max(seconds(times.to));
            heard.word.text.push_str(&token.text);
            heard.aligned = aligned.or(heard.aligned);
            continue;
        }
        words.push(Heard {
            word: Word {
                start: seconds(times.from),
                end: seconds(times.to),
                text: token.text,
            },
            aligned,
        });
    }
    if words.is_empty() && !segment.text.trim().is_empty() {
        words.push(Heard {
            word: Word {
                start: seconds(whole.from),
                end: seconds(whole.to),
                text: segment.text,
            },
            aligned: None,
        });
    }
    words
}

/// A token continues the previous word unless it starts with a space.
/// Chinese and Japanese characters are words of their own, since those languages use no spaces.
fn continues(word: &Word, token: &str) -> bool {
    let Some(first) = token.chars().next() else {
        return true;
    };
    !first.is_whitespace() && !is_unspaced_script(first) && !word.text.ends_with(is_unspaced_script)
}

pub(in crate::speech) fn is_unspaced_script(character: char) -> bool {
    matches!(character,
        '\u{3040}'..='\u{30ff}' // Hiragana and Katakana
        | '\u{3400}'..='\u{4dbf}' // CJK extension A
        | '\u{4e00}'..='\u{9fff}' // CJK unified ideographs
        | '\u{f900}'..='\u{faff}' // CJK compatibility ideographs
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn piece(offset: f64) -> Piece {
        Piece {
            path: PathBuf::from("piece.wav"),
            offset,
            speech: Vec::new(),
        }
    }

    #[test]
    fn word_pieces_are_joined_and_shifted_by_the_piece_offset() {
        let json = r#"{"transcription":[{"offsets":{"from":0,"to":2000},"text":" Captions appear","tokens":[
            {"offsets":{"from":0,"to":0},"text":"[_BEG_]","id":50364},
            {"offsets":{"from":100,"to":300},"text":" Capt","id":9480},
            {"offsets":{"from":300,"to":600},"text":"ions","id":626},
            {"offsets":{"from":700,"to":1100},"text":" appear","id":4204}
        ]}]}"#;
        let words = parse(json, &piece(10.)).unwrap();
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, " Captions");
        assert!((words[0].start - 10.1).abs() < 1e-9 && (words[0].end - 10.6).abs() < 1e-9);
        assert_eq!(words[1].text, " appear");
    }

    /// Times from a real whisper.cpp run: the speech stops at 3.17s and resumes at 3.96s.
    #[test]
    fn aligned_times_replace_the_rough_ones_and_a_pause_delays_the_next_word() {
        let json = r#"{"transcription":[
            {"offsets":{"from":0,"to":3840},"text":" a local recording.","tokens":[
                {"offsets":{"from":2380,"to":2450},"text":" a","id":257,"t_dtw":220},
                {"offsets":{"from":2450,"to":2940},"text":" local","id":2654,"t_dtw":246},
                {"offsets":{"from":2940,"to":3050},"text":" recording","id":6613,"t_dtw":314},
                {"offsets":{"from":3840,"to":3840},"text":".","id":13,"t_dtw":382}
            ]},
            {"offsets":{"from":3840,"to":8120},"text":" Captions","tokens":[
                {"offsets":{"from":3970,"to":4050},"text":" Capt","id":9480,"t_dtw":420},
                {"offsets":{"from":4150,"to":4460},"text":"ions","id":626,"t_dtw":444}
            ]}
        ]}"#;
        let words = parse(json, &piece(10.)).unwrap();
        let near = |value: f64, wanted: f64| (value - wanted).abs() < 1e-9;
        assert_eq!(words[2].text, " recording.");
        // The full stop is aligned to the silence, so the word ends with its letters.
        assert!(near(words[2].start, 12.46) && near(words[2].end, 13.14));
        assert_eq!(words[3].text, " Captions");
        // It cannot have started at the end of the word before the pause.
        assert!(words[3].start > 13.2 && near(words[3].end, 14.44));
    }

    #[test]
    fn chinese_characters_become_separate_words() {
        let json = r#"{"transcription":[{"offsets":{"from":0,"to":1000},"text":"你好","tokens":[
            {"offsets":{"from":0,"to":400},"text":"你","id":2166},
            {"offsets":{"from":400,"to":800},"text":"好","id":2131}
        ]}]}"#;
        let words = parse(json, &piece(0.)).unwrap();
        assert_eq!(
            words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>(),
            ["你", "好"]
        );
    }

    #[test]
    fn a_segment_without_usable_tokens_keeps_its_text() {
        let json =
            r#"{"transcription":[{"offsets":{"from":500,"to":900},"text":" Okay","tokens":[]}]}"#;
        let words = parse(json, &piece(0.)).unwrap();
        assert_eq!(
            words,
            vec![Word {
                start: 0.5,
                end: 0.9,
                text: " Okay".into()
            }]
        );
    }
}
