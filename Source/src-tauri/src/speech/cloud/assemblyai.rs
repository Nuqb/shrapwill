//! AssemblyAI: upload the audio, request a transcript, then wait for it.

use super::{poll, unexpected, Client, Labelled, SpeakerNames};
use crate::speech::timing::Word;
use cutline_core::media::Cancel;
use serde_json::{json, Value};

pub(super) const MODELS: &[&str] = &["assemblyai-stt-3-7", "universal-2"];
/// Covers languages the first model doesn't support.
const FALLBACK_MODEL: &str = "universal-2";
const BASE: &str = "https://api.assemblyai.com/v2";

pub(super) fn transcribe(
    client: &Client,
    wav: &[u8],
    language: Option<&str>,
    cancel: &Cancel,
) -> Result<Labelled, String> {
    let id = submit(client, wav, language)?;
    poll(client, cancel, || {
        let request = client
            .agent
            .get(format!("{BASE}/transcript/{id}"))
            .header("Authorization", &client.key);
        let status = client.get(request)?;
        match status.get("status").and_then(Value::as_str) {
            Some("completed") => parse(&status)
                .map(Some)
                .ok_or_else(|| unexpected(client.service)),
            Some("error") => {
                let reason = status
                    .get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("unknown error");
                Err(format!(
                    "AssemblyAI could not transcribe the audio: {reason}"
                ))
            }
            Some(_) => Ok(None),
            None => Err(unexpected(client.service)),
        }
    })
}

/// Uploads the audio and requests a transcript. Returns the transcript id.
fn submit(client: &Client, wav: &[u8], language: Option<&str>) -> Result<String, String> {
    let upload = client
        .agent
        .post(format!("{BASE}/upload"))
        .header("Authorization", &client.key)
        .header("Content-Type", "application/octet-stream");
    let upload = client.send(upload, wav)?;
    let audio = upload
        .get("upload_url")
        .and_then(Value::as_str)
        .ok_or_else(|| unexpected(client.service))?;
    let request = client
        .agent
        .post(format!("{BASE}/transcript"))
        .header("Authorization", &client.key)
        .header("Content-Type", "application/json");
    let body = request_body(&client.model, audio, language);
    let created = client.send(request, body.to_string().as_bytes())?;
    created
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| unexpected(client.service))
}

fn request_body(model: &str, audio: &str, language: Option<&str>) -> Value {
    let mut models = vec![model];
    if model != FALLBACK_MODEL {
        models.push(FALLBACK_MODEL);
    }
    let mut body = json!({
        "audio_url": audio,
        "speech_models": models,
        "punctuate": true,
        "format_text": true,
        "speaker_labels": true,
    });
    match language {
        Some(language) => {
            body["language_code"] = json!(language.split('-').next().unwrap_or(language))
        }
        None => {
            body["language_detection"] = json!(true);
            // The newest model follows language changes on its own; Universal-2 needs this.
            body["language_detection_options"] = json!({ "code_switching": true });
        }
    }
    body
}

pub(super) fn check(client: &Client) -> Result<(), String> {
    let request = client
        .agent
        .get(format!("{BASE}/transcript"))
        .query("limit", "1")
        .header("Authorization", &client.key);
    client.get(request).map(|_| ())
}

fn parse(json: &Value) -> Option<Labelled> {
    let mut heard = Labelled::default();
    let words = match json.get("words") {
        Some(Value::Null) | None => return Some(heard),
        Some(words) => words.as_array()?,
    };
    let mut names = SpeakerNames::default();
    for word in words {
        let timed = Word {
            start: word.get("start")?.as_f64()? / 1000.,
            end: word.get("end")?.as_f64()? / 1000.,
            text: format!(" {}", word.get("text")?.as_str()?),
        };
        heard.push(timed, names.number(word.get("speaker")));
    }
    Some(heard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn word_times_are_converted_from_milliseconds() {
        let json = json!({ "status": "completed", "words": [
            { "text": "Hello.", "start": 250, "end": 700, "confidence": 0.9, "speaker": "B" }
        ]});
        let heard = parse(&json).unwrap();
        assert_eq!(
            heard.words,
            vec![Word {
                start: 0.25,
                end: 0.7,
                text: " Hello.".into()
            }]
        );
        assert_eq!(heard.speakers, [Some(0)]);
        assert_eq!(
            parse(&json!({ "words": null })).unwrap(),
            Labelled::default()
        );
        assert_eq!(
            request_body("universal-2", "u", None)["speaker_labels"],
            json!(true)
        );
    }

    #[test]
    fn detection_is_requested_only_without_a_language() {
        let auto = request_body("assemblyai-stt-3-7", "u", None);
        assert_eq!(
            auto["speech_models"],
            json!(["assemblyai-stt-3-7", "universal-2"])
        );
        assert_eq!(auto["language_detection"], json!(true));
        let fixed = request_body("universal-2", "u", Some("pt-BR"));
        assert_eq!(fixed["speech_models"], json!(["universal-2"]));
        assert_eq!(fixed["language_code"], json!("pt"));
        assert!(fixed.get("language_detection").is_none());
    }
}
