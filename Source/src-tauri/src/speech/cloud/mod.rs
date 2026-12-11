//! Optional cloud transcription with the user's own API key.
//! Audio is only uploaded while the user has chosen one of these services.

mod assemblyai;
mod deepgram;
mod elevenlabs;
mod multipart;
mod openai;
mod speechmatics;

use super::{http, secrets, settings::CloudChoice, timing::Word};
use cutline_core::media::Cancel;
use serde::Serialize;
use std::{io::Read, sync::atomic::Ordering, time::Duration};
use url::Url;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Service {
    OpenAi,
    Groq,
    Deepgram,
    ElevenLabs,
    AssemblyAi,
    Speechmatics,
    Custom,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServiceInfo {
    id: &'static str,
    name: &'static str,
    models: &'static [&'static str],
    default_model: &'static str,
    custom_endpoint: bool,
    key_url: &'static str,
    /// Whether the service tells the speakers apart itself.
    labels_speakers: bool,
}

impl Service {
    pub const ALL: [Service; 7] = [
        Self::OpenAi,
        Self::Groq,
        Self::Deepgram,
        Self::ElevenLabs,
        Self::AssemblyAi,
        Self::Speechmatics,
        Self::Custom,
    ];

    pub fn find(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|service| service.id() == id)
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::OpenAi => "openai",
            Self::Groq => "groq",
            Self::Deepgram => "deepgram",
            Self::ElevenLabs => "elevenlabs",
            Self::AssemblyAi => "assemblyai",
            Self::Speechmatics => "speechmatics",
            Self::Custom => "custom",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::OpenAi => "OpenAI",
            Self::Groq => "Groq",
            Self::Deepgram => "Deepgram",
            Self::ElevenLabs => "ElevenLabs Scribe",
            Self::AssemblyAi => "AssemblyAI",
            Self::Speechmatics => "Speechmatics",
            Self::Custom => "Other (OpenAI-compatible)",
        }
    }

    /// Models offered for the service, recommended first.
    fn models(self) -> &'static [&'static str] {
        match self {
            Self::OpenAi => openai::OPENAI_MODELS,
            Self::Groq => openai::GROQ_MODELS,
            Self::Deepgram => deepgram::MODELS,
            Self::ElevenLabs => elevenlabs::MODELS,
            Self::AssemblyAi => assemblyai::MODELS,
            Self::Speechmatics => speechmatics::MODELS,
            Self::Custom => &[],
        }
    }

    pub fn default_model(self) -> &'static str {
        self.models().first().copied().unwrap_or("whisper-1")
    }

    pub fn custom_endpoint(self) -> bool {
        self == Self::Custom
    }

    fn key_url(self) -> &'static str {
        match self {
            Self::OpenAi => "platform.openai.com/api-keys",
            Self::Groq => "console.groq.com/keys",
            Self::Deepgram => "console.deepgram.com",
            Self::ElevenLabs => "elevenlabs.io/app/settings/api-keys",
            Self::AssemblyAi => "assemblyai.com/dashboard",
            Self::Speechmatics => "portal.speechmatics.com",
            Self::Custom => "",
        }
    }

    pub fn info(&self) -> ServiceInfo {
        ServiceInfo {
            id: self.id(),
            name: self.name(),
            models: self.models(),
            default_model: self.default_model(),
            custom_endpoint: self.custom_endpoint(),
            key_url: self.key_url(),
            labels_speakers: self.labels_speakers(),
        }
    }

    /// Whether the service tells the speakers apart itself, in the same request.
    pub fn labels_speakers(self) -> bool {
        matches!(
            self,
            Self::Deepgram | Self::ElevenLabs | Self::AssemblyAi | Self::Speechmatics
        )
    }
}

/// A configured connection to one cloud service.
pub(super) struct Client {
    service: Service,
    model: String,
    endpoint: String,
    key: String,
    agent: ureq::Agent,
}

impl std::fmt::Debug for Client {
    // Never print the API key.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Client")
            .field("service", &self.service)
            .field("model", &self.model)
            .finish_non_exhaustive()
    }
}

impl Clone for Client {
    fn clone(&self) -> Self {
        Self {
            service: self.service,
            model: self.model.clone(),
            endpoint: self.endpoint.clone(),
            key: self.key.clone(),
            agent: self.agent.clone(),
        }
    }
}

impl Client {
    pub fn new(service: Service, choice: &CloudChoice, key: String) -> Result<Self, String> {
        let model = Some(choice.model.trim())
            .filter(|model| !model.is_empty())
            .unwrap_or(service.default_model())
            .to_owned();
        let endpoint = if service.custom_endpoint() {
            let endpoint = choice.endpoint.trim().trim_end_matches('/');
            if endpoint.is_empty() {
                return Err("Enter the service address in Settings > Captions & speech.".into());
            }
            validate_endpoint(endpoint)?;
            endpoint.to_owned()
        } else {
            String::new()
        };
        Ok(Self {
            service,
            model,
            endpoint,
            key,
            agent: http::agent(Duration::from_secs(15 * 60)),
        })
    }

    /// Whether the service follows changes between languages within one upload.
    /// Whisper-based services pick one language per upload, so their audio is split
    /// into stretches of speech instead.
    pub fn follows_language_changes(&self) -> bool {
        match self.service {
            Service::OpenAi | Service::Groq | Service::Custom => false,
            Service::Deepgram | Service::ElevenLabs | Service::AssemblyAi => true,
            Service::Speechmatics => self.model == speechmatics::MULTILINGUAL_MODEL,
        }
    }

    /// Whether the chosen model returns the time of each word. Without them, word times are
    /// estimated from where speech was found.
    /// Whether the service tells the speakers apart itself, in the same request.
    pub fn labels_speakers(&self) -> bool {
        self.service.labels_speakers()
    }

    pub fn times_words(&self) -> bool {
        match self.service {
            Service::OpenAi | Service::Groq | Service::Custom => openai::times_words(&self.model),
            _ => true,
        }
    }

    /// Transcribes one WAV file. Word times are relative to the start of the file.
    /// `speech` lists where speech was found in it, for models that return text only.
    pub fn transcribe(
        &self,
        wav: &[u8],
        language: Option<&str>,
        speech: &[(f64, f64)],
        cancel: &Cancel,
    ) -> Result<Labelled, String> {
        let result = match self.service {
            Service::OpenAi | Service::Groq | Service::Custom => {
                openai::transcribe(self, wav, language, speech).map(Labelled::plain)
            }
            Service::Deepgram => deepgram::transcribe(self, wav, language),
            Service::ElevenLabs => elevenlabs::transcribe(self, wav, language),
            Service::AssemblyAi => assemblyai::transcribe(self, wav, language, cancel),
            Service::Speechmatics => speechmatics::transcribe(self, wav, language, cancel),
        };
        result.map_err(|error| secrets::redact(&error, &self.key))
    }

    /// Sends a small request that only succeeds with a valid key.
    pub fn check(&self) -> Result<(), String> {
        let result = match self.service {
            Service::OpenAi | Service::Groq | Service::Custom => openai::check(self),
            Service::Deepgram => deepgram::check(self),
            Service::ElevenLabs => elevenlabs::check(self),
            Service::AssemblyAi => assemblyai::check(self),
            Service::Speechmatics => speechmatics::check(self),
        };
        result.map_err(|error| secrets::redact(&error, &self.key))
    }

    /// Sends a request and reads a JSON response, explaining failures.
    fn send(
        &self,
        request: ureq::RequestBuilder<ureq::typestate::WithBody>,
        body: &[u8],
    ) -> Result<serde_json::Value, String> {
        read_json(
            self.service,
            request.send(body).map_err(http::connection_error)?,
        )
    }

    fn get(
        &self,
        request: ureq::RequestBuilder<ureq::typestate::WithoutBody>,
    ) -> Result<serde_json::Value, String> {
        read_json(
            self.service,
            request.call().map_err(http::connection_error)?,
        )
    }
}

/// The words of one piece of audio and, from services that tell speakers apart, who said
/// each: a number that holds only within that piece.
#[derive(Debug, Default, PartialEq)]
pub(in crate::speech) struct Labelled {
    pub words: Vec<Word>,
    /// One entry for each word, or none when the service does not label speakers.
    pub speakers: Vec<Option<usize>>,
}

impl Labelled {
    fn plain(words: Vec<Word>) -> Self {
        Self {
            words,
            speakers: Vec::new(),
        }
    }

    fn push(&mut self, word: Word, speaker: Option<usize>) {
        self.words.push(word);
        self.speakers.push(speaker);
    }
}

/// Numbers a service's speaker names in the order they are first heard.
#[derive(Default)]
struct SpeakerNames(Vec<String>);

impl SpeakerNames {
    fn number(&mut self, name: Option<&serde_json::Value>) -> Option<usize> {
        let name = match name? {
            serde_json::Value::String(name) => name.clone(),
            serde_json::Value::Number(number) => number.to_string(),
            _ => return None,
        };
        let known = self.0.iter().position(|known| *known == name);
        Some(known.unwrap_or_else(|| {
            self.0.push(name);
            self.0.len() - 1
        }))
    }
}

const MAX_RESPONSE: u64 = 32 * 1024 * 1024;

fn read_json(service: Service, mut response: http::Response) -> Result<serde_json::Value, String> {
    if !response.status().is_success() {
        return Err(http::status_error(service.name(), &mut response));
    }
    let mut text = String::new();
    response
        .body_mut()
        .as_reader()
        .take(MAX_RESPONSE)
        .read_to_string(&mut text)
        .map_err(|_| format!("{} sent an incomplete response.", service.name()))?;
    serde_json::from_str(&text)
        .map_err(|_| format!("{} sent an unexpected response.", service.name()))
}

fn unexpected(service: Service) -> String {
    format!("{} sent an unexpected response.", service.name())
}

/// Longest wait for a queued transcription.
const MAX_WAIT_SECONDS: u64 = 15 * 60;

/// Checks a queued transcription every two seconds until `check` returns a result.
fn poll<T>(
    client: &Client,
    cancel: &Cancel,
    mut check: impl FnMut() -> Result<Option<T>, String>,
) -> Result<T, String> {
    for _ in 0..MAX_WAIT_SECONDS / 2 {
        for _ in 0..20 {
            if cancel.load(Ordering::Acquire) {
                return Err("Cancelled".into());
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        if let Some(result) = check()? {
            return Ok(result);
        }
    }
    Err(format!(
        "{} took too long to transcribe the audio. Try again later.",
        client.service.name()
    ))
}

/// Accepts HTTPS addresses, and plain HTTP only for services running on this computer.
pub(crate) fn validate_endpoint(endpoint: &str) -> Result<(), String> {
    let url =
        Url::parse(endpoint).map_err(|_| "Enter a full service address starting with https://.")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match url.scheme() {
        "https" => Ok(()),
        "http" if local => Ok(()),
        _ => Err(
            "The service address must start with https:// (http:// is allowed only for localhost)."
                .into(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_must_be_secure_unless_local() {
        assert!(validate_endpoint("https://api.example.com/v1").is_ok());
        assert!(validate_endpoint("http://localhost:8000/v1").is_ok());
        assert!(validate_endpoint("http://example.com/v1").is_err());
        assert!(validate_endpoint("example.com").is_err());
    }

    #[test]
    fn every_service_has_an_id_name_and_default_model() {
        for service in Service::ALL {
            assert_eq!(Service::find(service.id()), Some(service));
            assert!(!service.name().is_empty());
            assert!(!service.default_model().is_empty());
        }
    }

    #[test]
    fn a_custom_service_needs_an_address() {
        let choice = CloudChoice::default();
        assert!(Client::new(Service::Custom, &choice, "key".into()).is_err());
        let client = Client::new(Service::OpenAi, &choice, "key".into()).unwrap();
        assert_eq!(client.model, Service::OpenAi.default_model());
    }
}
