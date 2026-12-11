//! Speech-to-text providers. Each provider turns pieces of audio into timed words.

pub(super) mod local;

pub(super) use local::is_unspaced_script;

use super::{
    align, cloud, engine,
    timing::{Turn, Word},
};
use cutline_core::media::Cancel;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// A WAV file to transcribe, starting `offset` seconds into the analysed audio.
pub(super) struct Piece {
    pub path: PathBuf,
    pub offset: f64,
    /// Where speech was found, in seconds from the start of the piece.
    pub speech: Vec<(f64, f64)>,
}

/// The chosen transcription provider.
#[derive(Clone, Debug)]
pub(super) enum Engine {
    Local(local::Model),
    /// A service, and a local model that times the words of services returning text only.
    Cloud(cloud::Client, Option<local::Model>),
}

impl Engine {
    /// Whisper chooses one language for each piece of audio, so with automatic detection its
    /// audio is split at pauses to catch language changes. Providers that follow language
    /// changes themselves, and any provider given a fixed language, get the whole window.
    /// Providers that return text without word times are always split, so their words can be
    /// matched to what the local model heard piece by piece.
    pub fn splits_by_speech(&self, language: Option<&str>) -> bool {
        if !self.times_words() {
            return true;
        }
        language.is_none()
            && match self {
                Self::Local(_) => true,
                Self::Cloud(client, _) => !client.follows_language_changes(),
            }
    }

    /// Whether the provider returns the time of each word.
    fn times_words(&self) -> bool {
        match self {
            Self::Local(_) => true,
            Self::Cloud(client, _) => client.times_words(),
        }
    }

    /// Whether word times come from the audio rather than an estimate.
    pub fn knows_word_times(&self) -> bool {
        self.times_words() || matches!(self, Self::Cloud(_, Some(_)))
    }
}

/// The provider and language chosen for a caption job.
#[derive(Clone, Debug)]
pub(super) struct Setup {
    pub engine: Engine,
    /// A fixed language code, or `None` to detect the language.
    pub language: Option<String>,
}

pub(super) struct Request<'a> {
    /// Folder of the bundled speech programs.
    pub directory: &'a Path,
    pub pieces: &'a [Piece],
    /// A fixed language code, or `None` to detect the language.
    pub language: Option<&'a str>,
    pub cancel: &'a Cancel,
}

/// What a provider made of the audio.
#[derive(Default)]
pub(super) struct Recognised {
    pub words: Vec<Word>,
    /// Who spoke when, from a service that tells speakers apart itself. Its speaker numbers
    /// hold within one piece: piece `p` uses numbers from `p * PIECE_SPEAKERS`.
    pub voices: Option<Vec<Turn>>,
}

/// Speaker numbers set aside for each piece of audio.
pub(super) const PIECE_SPEAKERS: usize = 1000;

pub(super) fn transcribe(engine: &Engine, request: &Request) -> Result<Recognised, String> {
    if request.pieces.is_empty() {
        return Ok(Recognised::default());
    }
    let plain = |words| Recognised {
        words,
        voices: None,
    };
    match engine {
        Engine::Local(model) => local::transcribe(model, request).map(plain),
        Engine::Cloud(client, timer) => {
            let (pieces, voices) = transcribe_online(client, request)?;
            let timer = timer.as_ref().filter(|_| !client.times_words());
            let Some(heard) = timer.and_then(|model| hear(model, request).transpose()) else {
                let words = pieces.into_iter().flatten().collect();
                return Ok(Recognised { words, voices });
            };
            let heard = heard?;
            let aligned = pieces.into_iter().zip(heard);
            Ok(plain(
                aligned
                    .flat_map(|(text, heard)| align::align(text, &heard))
                    .collect(),
            ))
        }
    }
}

/// What the local model heard in each piece. A local failure keeps the estimated times,
/// unless the job was cancelled.
fn hear(model: &local::Model, request: &Request) -> Result<Option<Vec<Vec<Word>>>, String> {
    match local::transcribe_pieces(model, request) {
        Ok(heard) if heard.len() == request.pieces.len() => Ok(Some(heard)),
        _ => engine::check_cancel(request.cancel).map(|()| None),
    }
}

/// The words of each piece, and who spoke when if the service says.
type Online = (Vec<Vec<Word>>, Option<Vec<Turn>>);

/// Uploads each piece in turn, returning the words of each piece and, from a service that
/// tells speakers apart, who spoke when. Pieces with no detected speech were never written.
fn transcribe_online(client: &cloud::Client, request: &Request) -> Result<Online, String> {
    let mut words = Vec::with_capacity(request.pieces.len());
    let mut voices = Vec::new();
    for (index, piece) in request.pieces.iter().enumerate() {
        engine::check_cancel(request.cancel)?;
        let wav = fs::read(request.directory.join(&piece.path)).map_err(|e| e.to_string())?;
        let found = client.transcribe(&wav, request.language, &piece.speech, request.cancel)?;
        let heard: Vec<Word> = (found.words.into_iter())
            .map(|word| Word {
                start: word.start + piece.offset,
                end: word.end + piece.offset,
                text: word.text,
            })
            .collect();
        voices.extend(speaker_turns(&heard, &found.speakers, index));
        words.push(heard);
    }
    Ok((words, client.labels_speakers().then_some(voices)))
}

/// Joins each run of words by one speaker into a turn.
fn speaker_turns(words: &[Word], speakers: &[Option<usize>], piece: usize) -> Vec<Turn> {
    let mut turns: Vec<Turn> = Vec::new();
    let mut running = None;
    for (word, speaker) in words.iter().zip(speakers) {
        let speaker = speaker.map(|speaker| piece * PIECE_SPEAKERS + speaker % PIECE_SPEAKERS);
        match (speaker, turns.last_mut()) {
            (Some(speaker), Some(turn)) if running == Some(speaker) => {
                turn.end = turn.end.max(word.end);
            }
            (Some(speaker), _) => turns.push(Turn {
                start: word.start,
                end: word.end.max(word.start),
                speaker,
            }),
            (None, _) => {}
        }
        running = speaker;
    }
    turns
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_of_words_by_one_speaker_become_turns_numbered_for_their_piece() {
        let word = |start: f64| Word {
            start,
            end: start + 0.4,
            text: " x".into(),
        };
        let words = [word(0.), word(0.5), word(1.), word(1.5), word(2.)];
        let speakers = [Some(0), Some(0), Some(1), None, Some(1)];
        let turns = speaker_turns(&words, &speakers, 2);
        let found: Vec<_> = (turns.iter())
            .map(|turn| (turn.start, turn.end, turn.speaker))
            .collect();
        assert_eq!(found, [(0., 0.9, 2000), (1., 1.4, 2001), (2., 2.4, 2001)]);
    }
}
