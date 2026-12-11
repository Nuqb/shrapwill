//! Speechmatics batch transcription: create a job, wait for it, then read the transcript.

use super::{multipart::Form, poll, unexpected, Client, Labelled, SpeakerNames};
use crate::speech::timing::Word;
use cutline_core::media::Cancel;
use serde_json::{json, Value};

/// `melia-1` follows changes between languages. The others detect one language per upload.
pub(super) const MODELS: &[&str] = &["melia-1", "enhanced", "standard"];
pub(super) const MULTILINGUAL_MODEL: &str = "melia-1";
const BASE: &str = "https://eu1.asr.api.speechmatics.com/v2";

pub(super) fn transcribe(
    client: &Client,
    wav: &[u8],
    language: Option<&str>,
    cancel: &Cancel,
) -> Result<Labelled, String> {
    let id = submit(client, wav, language)?;
    let authorization = format!("Bearer {}", client.key);
    poll(client, cancel, || {
        let request = client.agent.get(format!("{BASE}/jobs/{id}"));
        let job = client.get(request.header("Authorization", &authorization))?;
        match job.pointer("/job/status").and_then(Value::as_str) {
            Some("done") => {
                let request = client
                    .agent
                    .get(format!("{BASE}/jobs/{id}/transcript"))
                    .query("format", "json-v2")
                    .header("Authorization", &authorization);
                let transcript = client.get(request)?;
                parse(&transcript)
                    .map(Some)
                    .ok_or_else(|| unexpected(client.service))
            }
            Some("rejected" | "deleted" | "expired") => {
                Err("Speechmatics could not transcribe the audio.".into())
            }
            Some(_) => Ok(None),
            None => Err(unexpected(client.service)),
        }
    })
}

/// Creates a transcription job. Returns the job id.
fn submit(client: &Client, wav: &[u8], language: Option<&str>) -> Result<String, String> {
    let config = config(&client.model, language);
    let (content_type, body) = Form::new()
        .text("config", &config.to_string())
        .wav("data_file", wav)
        .finish();
    let request = client
        .agent
        .post(format!("{BASE}/jobs"))
        .header("Authorization", format!("Bearer {}", client.key))
        .header("Content-Type", content_type);
    let created = client.send(request, &body)?;
    created
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| unexpected(client.service))
}

/// Melia handles mixed languages with `multi`. A fixed language uses the Enhanced model,
/// since Melia only accepts `multi`.
fn config(model: &str, language: Option<&str>) -> Value {
    let (model, language) = match language {
        Some(language) if model == MULTILINGUAL_MODEL => ("enhanced", language),
        Some(language) => (model, language),
        None if model == MULTILINGUAL_MODEL => (model, "multi"),
        None => (model, "auto"),
    };
    json!({
        "type": "transcription",
        "transcription_config": {
            "language": language.split('-').next().unwrap_or(language),
            "model": model,
            "diarization": "speaker"
        }
    })
}

pub(super) fn check(client: &Client) -> Result<(), String> {
    let request = client
        .agent
        .get(format!("{BASE}/jobs/"))
        .query("limit", "1")
        .header("Authorization", format!("Bearer {}", client.key));
    client.get(request).map(|_| ())
}

/// Speechmatics' label for speech it could not give to a speaker.
const UNKNOWN_SPEAKER: &str = "UU";

fn parse(json: &Value) -> Option<Labelled> {
    let mut heard = Labelled::default();
    let mut names = SpeakerNames::default();
    for item in json.get("results")?.as_array()? {
        let content = item
            .pointer("/alternatives/0/content")
            .and_then(Value::as_str);
        let (Some(content), Some(start), Some(end)) = (
            content,
            item.get("start_time").and_then(Value::as_f64),
            item.get("end_time").and_then(Value::as_f64),
        ) else {
            continue;
        };
        match item.get("type").and_then(Value::as_str) {
            Some("word") => {
                let speaker = item
                    .pointer("/alternatives/0/speaker")
                    .filter(|speaker| speaker.as_str() != Some(UNKNOWN_SPEAKER));
                let word = Word {
                    start,
                    end,
                    text: format!(" {content}"),
                };
                heard.push(word, names.number(speaker));
            }
            Some("punctuation") => match (
                item.get("attaches_to").and_then(Value::as_str),
                heard.words.last_mut(),
            ) {
                (Some("previous") | None, Some(previous)) => previous.text.push_str(content),
                _ => {
                    let word = Word {
                        start,
                        end,
                        text: format!(" {content}"),
                    };
                    heard.push(word, None);
                }
            },
            // Other item types, such as entities, repeat the words.
            _ => {}
        }
    }
    Some(heard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn punctuation_attaches_to_the_previous_word() {
        let json = json!({ "results": [
            { "type": "word", "start_time": 0.1, "end_time": 0.4, "alternatives": [{ "content": "Bonjour", "language": "fr", "speaker": "S1" }] },
            { "type": "punctuation", "start_time": 0.4, "end_time": 0.4, "attaches_to": "previous", "alternatives": [{ "content": "," }] },
            { "type": "word", "start_time": 0.5, "end_time": 0.9, "alternatives": [{ "content": "hello", "language": "en", "speaker": "UU" }] },
            { "type": "entity", "start_time": 0.5, "end_time": 0.9, "alternatives": [{ "content": "hello" }] }
        ]});
        let heard = parse(&json).unwrap();
        assert_eq!(heard.speakers, [Some(0), None]);
        let text: String = heard.words.into_iter().map(|w| w.text).collect();
        assert_eq!(text, " Bonjour, hello");
        let diarization = &config("melia-1", None)["transcription_config"]["diarization"];
        assert_eq!(diarization, &json!("speaker"));
    }

    #[test]
    fn melia_follows_mixed_languages_and_fixed_languages_use_enhanced() {
        assert_eq!(
            config("melia-1", None)["transcription_config"]["language"],
            json!("multi")
        );
        assert_eq!(
            config("melia-1", Some("de"))["transcription_config"]["model"],
            json!("enhanced")
        );
        assert_eq!(
            config("standard", None)["transcription_config"]["language"],
            json!("auto")
        );
    }
}
