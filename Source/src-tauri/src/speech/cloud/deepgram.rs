//! Deepgram pre-recorded transcription.

use super::{unexpected, Client, Labelled, SpeakerNames};
use crate::speech::timing::Word;
use serde_json::Value;

pub(super) const MODELS: &[&str] = &["nova-3", "nova-2"];
const BASE: &str = "https://api.deepgram.com/v1";

pub(super) fn transcribe(
    client: &Client,
    wav: &[u8],
    language: Option<&str>,
) -> Result<Labelled, String> {
    // `multi` follows changes between languages within the audio.
    let language = language.unwrap_or("multi");
    let request = client
        .agent
        .post(format!("{BASE}/listen"))
        .query("model", &client.model)
        .query("language", language)
        .query("smart_format", "true")
        .query("punctuate", "true")
        .query("diarize", "true")
        .header("Authorization", format!("Token {}", client.key))
        .header("Content-Type", "audio/wav");
    let json = client.send(request, wav)?;
    parse(&json).ok_or_else(|| unexpected(client.service))
}

pub(super) fn check(client: &Client) -> Result<(), String> {
    let request = client
        .agent
        .get(format!("{BASE}/projects"))
        .header("Authorization", format!("Token {}", client.key));
    client.get(request).map(|_| ())
}

fn parse(json: &Value) -> Option<Labelled> {
    let words = json
        .pointer("/results/channels/0/alternatives/0/words")?
        .as_array()?;
    let mut names = SpeakerNames::default();
    let mut heard = Labelled::default();
    for word in words {
        let text = word
            .get("punctuated_word")
            .or_else(|| word.get("word"))?
            .as_str()?;
        let timed = Word {
            start: word.get("start")?.as_f64()?,
            end: word.get("end")?.as_f64()?,
            text: format!(" {text}"),
        };
        heard.push(timed, names.number(word.get("speaker")));
    }
    Some(heard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn punctuated_words_are_read() {
        let json = serde_json::json!({ "results": { "channels": [{ "alternatives": [{
            "transcript": "Hola, hello.",
            "words": [
                { "word": "hola", "punctuated_word": "Hola,", "start": 0.08, "end": 0.4, "language": "es", "speaker": 1 },
                { "word": "hello", "punctuated_word": "hello.", "start": 0.5, "end": 0.9, "language": "en", "speaker": 0 }
            ]
        }]}]}});
        let heard = parse(&json).unwrap();
        assert_eq!(heard.speakers, [Some(0), Some(1)]);
        let words = heard.words;
        let text: String = words.iter().map(|w| w.text.as_str()).collect();
        assert_eq!(text, " Hola, hello.");
        assert_eq!(words[0].start, 0.08);
    }

    #[test]
    fn a_response_without_words_is_unexpected() {
        assert!(parse(&serde_json::json!({ "results": {} })).is_none());
    }
}
