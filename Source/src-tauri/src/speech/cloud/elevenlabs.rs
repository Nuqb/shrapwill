//! ElevenLabs Scribe speech to text.

use super::{multipart::Form, unexpected, Client, Labelled, SpeakerNames};
use crate::speech::{http, timing::Word};
use serde_json::Value;

pub(super) const MODELS: &[&str] = &["scribe_v3", "scribe_v2"];
const BASE: &str = "https://api.elevenlabs.io/v1";

pub(super) fn transcribe(
    client: &Client,
    wav: &[u8],
    language: Option<&str>,
) -> Result<Labelled, String> {
    // Without a language code, Scribe detects languages and follows changes between them.
    let mut form = Form::new()
        .text("model_id", &client.model)
        .text("timestamps_granularity", "word")
        .text("tag_audio_events", "false")
        .text("diarize", "true");
    if let Some(language) = language {
        form = form.text(
            "language_code",
            language.split('-').next().unwrap_or(language),
        );
    }
    let (content_type, body) = form.wav("file", wav).finish();
    let request = client
        .agent
        .post(format!("{BASE}/speech-to-text"))
        .header("xi-api-key", &client.key)
        .header("Content-Type", content_type);
    let json = client.send(request, &body)?;
    parse(&json).ok_or_else(|| unexpected(client.service))
}

/// Keys can be limited to speech to text, so a key that may not read account details
/// (403) still counts as accepted. Only 401 means the key is wrong.
pub(super) fn check(client: &Client) -> Result<(), String> {
    let mut response = client
        .agent
        .get(format!("{BASE}/user"))
        .header("xi-api-key", &client.key)
        .call()
        .map_err(http::connection_error)?;
    match response.status().as_u16() {
        200..=299 | 403 => Ok(()),
        _ => Err(http::status_error(client.service.name(), &mut response)),
    }
}

fn parse(json: &Value) -> Option<Labelled> {
    let mut words = Labelled::default();
    let mut names = SpeakerNames::default();
    let mut spaced = false;
    for item in json.get("words")?.as_array()? {
        let text = item.get("text")?.as_str()?;
        match item.get("type").and_then(Value::as_str) {
            Some("spacing") => spaced = true,
            Some("word") | None => {
                let (Some(start), Some(end)) = (
                    item.get("start").and_then(Value::as_f64),
                    item.get("end").and_then(Value::as_f64),
                ) else {
                    continue;
                };
                let space = if spaced || words.words.is_empty() {
                    " "
                } else {
                    ""
                };
                let word = Word {
                    start,
                    end,
                    text: format!("{space}{text}"),
                };
                words.push(word, names.number(item.get("speaker_id")));
                spaced = false;
            }
            // Audio events such as "(laughter)" are not captioned.
            Some(_) => {}
        }
    }
    Some(words)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spacing_tokens_join_words_and_events_are_skipped() {
        let json = serde_json::json!({ "words": [
            { "text": "Hi,", "type": "word", "start": 0.1, "end": 0.3, "speaker_id": "speaker_0" },
            { "text": " ", "type": "spacing", "start": 0.3, "end": 0.4 },
            { "text": "(laughter)", "type": "audio_event", "start": 0.4, "end": 0.9 },
            { "text": "friend.", "type": "word", "start": 1.0, "end": 1.4, "speaker_id": "speaker_1" },
            { "text": "你", "type": "word", "start": 1.5, "end": 1.6 },
            { "text": "好", "type": "word", "start": 1.6, "end": 1.7 }
        ]});
        let heard = parse(&json).unwrap();
        assert_eq!(heard.speakers, [Some(0), Some(1), None, None]);
        let text: String = heard.words.into_iter().map(|w| w.text).collect();
        assert_eq!(text, " Hi, friend.你好");
    }
}
