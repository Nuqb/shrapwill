//! OpenAI's audio transcription API, also offered by Groq and other compatible services.

use super::{multipart::Form, unexpected, Client, Service};
use crate::speech::{estimate, timing::Word};
use serde_json::Value;

/// Recommended first. Only `whisper-1` returns word times; the GPT models return text, so
/// their word times are estimated from where speech was found. OpenAI retires `whisper-1`
/// and the `gpt-4o` models on 26 February 2027.
pub(super) const OPENAI_MODELS: &[&str] = &[
    "gpt-transcribe",
    "gpt-4o-transcribe",
    "gpt-4o-mini-transcribe",
    "whisper-1",
];
pub(super) const GROQ_MODELS: &[&str] = &["whisper-large-v3-turbo", "whisper-large-v3"];

fn base(client: &Client) -> &str {
    match client.service {
        Service::Groq => "https://api.groq.com/openai/v1",
        Service::Custom => &client.endpoint,
        _ => "https://api.openai.com/v1",
    }
}

/// Whisper models return word times. OpenAI's GPT transcription models return text only.
pub(super) fn times_words(model: &str) -> bool {
    !model.starts_with("gpt-")
}

/// The form field for a fixed language. `gpt-transcribe` takes a list of possible languages.
fn language_field(model: &str) -> &'static str {
    if model.starts_with("gpt-") && !model.starts_with("gpt-4o") {
        "languages[]"
    } else {
        "language"
    }
}

pub(super) fn transcribe(
    client: &Client,
    wav: &[u8],
    language: Option<&str>,
    speech: &[(f64, f64)],
) -> Result<Vec<Word>, String> {
    let timed = times_words(&client.model);
    let mut form = Form::new().text("model", &client.model);
    if timed {
        form = form
            .text("response_format", "verbose_json")
            .text("timestamp_granularities[]", "word")
            .text("temperature", "0");
    }
    if let Some(language) = language {
        // These services take the base language code, without a region.
        let code = language.split('-').next().unwrap_or(language);
        form = form.text(language_field(&client.model), code);
    }
    let (content_type, body) = form.wav("file", wav).finish();
    let request = client
        .agent
        .post(format!("{}/audio/transcriptions", base(client)))
        .header("Authorization", format!("Bearer {}", client.key))
        .header("Content-Type", content_type);
    let json = client.send(request, &body)?;
    let words = if timed {
        parse(&json)
    } else {
        let text = json.get("text").and_then(Value::as_str);
        text.map(|text| estimate::spread(text, speech))
    };
    words.ok_or_else(|| unexpected(client.service))
}

pub(super) fn check(client: &Client) -> Result<(), String> {
    let request = client
        .agent
        .get(format!("{}/models", base(client)))
        .header("Authorization", format!("Bearer {}", client.key));
    client.get(request).map(|_| ())
}

fn parse(json: &Value) -> Option<Vec<Word>> {
    let mut words = words(json)?;
    if let Some(text) = json.get("text").and_then(Value::as_str) {
        punctuate(&mut words, text);
    }
    Some(words)
}

fn words(json: &Value) -> Option<Vec<Word>> {
    let words = match json.get("words") {
        Some(words) => words.as_array()?,
        // No speech: some compatible services leave the list out.
        None if json.get("text").is_some() => return Some(Vec::new()),
        None => return None,
    };
    words
        .iter()
        .map(|word| {
            Some(Word {
                start: word.get("start")?.as_f64()?,
                end: word.get("end")?.as_f64()?,
                text: format!(" {}", word.get("word")?.as_str()?.trim()),
            })
        })
        .collect()
}

/// Word lists from Whisper services leave out punctuation and capitals that the full text
/// has. Copies each matching word from the text, in order.
fn punctuate(words: &mut [Word], text: &str) {
    let plain = |word: &str| -> String {
        word.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect()
    };
    let mut written = text.split_whitespace().peekable();
    for word in words.iter_mut() {
        let wanted = plain(&word.text);
        if wanted.is_empty() {
            continue;
        }
        let mut lookahead = written.clone();
        for _ in 0..4 {
            let Some(candidate) = lookahead.next() else {
                break;
            };
            if plain(candidate) == wanted {
                word.text = format!(" {candidate}");
                written = lookahead;
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_read_from_a_verbose_response() {
        let json = serde_json::json!({
            "text": "Hello there.",
            "language": "english",
            "words": [
                { "word": "Hello", "start": 0.12, "end": 0.48 },
                { "word": "there.", "start": 0.5, "end": 0.9 }
            ]
        });
        let words = parse(&json).unwrap();
        assert_eq!(words.len(), 2);
        assert_eq!(
            words[1],
            Word {
                start: 0.5,
                end: 0.9,
                text: " there.".into()
            }
        );
    }

    #[test]
    fn punctuation_is_copied_from_the_full_text() {
        let json = serde_json::json!({
            "text": "Well, hello there! How's it going?",
            "words": [
                { "word": "well", "start": 0.0, "end": 0.2 },
                { "word": "hello", "start": 0.3, "end": 0.5 },
                { "word": "there", "start": 0.5, "end": 0.7 },
                { "word": "Hows", "start": 1.0, "end": 1.2 },
                { "word": "it", "start": 1.2, "end": 1.3 },
                { "word": "going", "start": 1.3, "end": 1.6 }
            ]
        });
        let text: String = parse(&json).unwrap().into_iter().map(|w| w.text).collect();
        assert_eq!(text, " Well, hello there! How's it going?");
    }

    #[test]
    fn gpt_models_return_text_only_and_gpt_transcribe_takes_a_language_list() {
        assert!(times_words("whisper-1") && times_words("whisper-large-v3"));
        assert!(!times_words("gpt-transcribe") && !times_words("gpt-4o-mini-transcribe"));
        assert_eq!(language_field("gpt-transcribe"), "languages[]");
        assert_eq!(language_field("gpt-4o-transcribe"), "language");
        assert_eq!(language_field("whisper-1"), "language");
    }

    #[test]
    fn a_response_without_words_is_empty_or_unexpected() {
        assert_eq!(parse(&serde_json::json!({ "text": "" })).unwrap(), vec![]);
        assert!(parse(&serde_json::json!({ "error": "x" })).is_none());
    }
}
