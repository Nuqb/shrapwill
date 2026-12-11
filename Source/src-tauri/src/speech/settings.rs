//! The saved transcription choice: provider, model and language.

use super::{
    cloud::{self, Service},
    models, secrets,
    transcribe::{Engine, Setup},
};
use cutline_core::model::atomic_write;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::Path};

const FILE: &str = "transcription.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Settings {
    /// `local`, or the id of a cloud service.
    pub provider: String,
    pub local_model: String,
    /// `auto`, or a language code such as `en` or `pt`.
    pub language: String,
    /// Per-service choices, keyed by service id.
    pub cloud: BTreeMap<String, CloudChoice>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct CloudChoice {
    pub model: String,
    /// Only used by the custom OpenAI-compatible service.
    pub endpoint: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            provider: LOCAL.into(),
            local_model: models::BUILT_IN.into(),
            language: AUTO.into(),
            cloud: BTreeMap::new(),
        }
    }
}

pub(super) const LOCAL: &str = "local";
const AUTO: &str = "auto";

pub(super) fn read(data: &Path) -> Settings {
    fs::read(data.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub(super) fn write(data: &Path, settings: &Settings) -> Result<(), String> {
    validate(settings)?;
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write(&data.join(FILE), &bytes)
}

fn validate(settings: &Settings) -> Result<(), String> {
    if settings.provider != LOCAL && Service::find(&settings.provider).is_none() {
        return Err("Choose a supported transcription service.".into());
    }
    if !models::known(&settings.local_model) {
        return Err("Choose a supported speech model.".into());
    }
    if settings.language != AUTO && !valid_language(&settings.language) {
        return Err("Choose a supported language.".into());
    }
    for (id, choice) in &settings.cloud {
        let service = Service::find(id).ok_or("Choose a supported transcription service.")?;
        if choice.model.len() > 100 || choice.model.chars().any(char::is_control) {
            return Err("The model name is too long or contains invalid characters.".into());
        }
        if service.custom_endpoint() && !choice.endpoint.is_empty() {
            cloud::validate_endpoint(&choice.endpoint)?;
        }
    }
    Ok(())
}

/// Accepts language codes like `en`, `yue` or `pt-BR`.
fn valid_language(code: &str) -> bool {
    let mut parts = code.split('-');
    let language = parts.next().unwrap_or_default();
    let region = parts.next();
    parts.next().is_none()
        && (2..=3).contains(&language.len())
        && language.chars().all(|c| c.is_ascii_lowercase())
        && region.is_none_or(|r| {
            (2..=4).contains(&r.len()) && r.chars().all(|c| c.is_ascii_alphanumeric())
        })
}

/// Builds the provider setup for a caption job from the saved settings.
pub(super) fn setup(data: &Path, engine: &Path) -> Result<Setup, String> {
    let settings = read(data);
    let language = (settings.language != AUTO).then(|| settings.language.clone());
    if settings.provider == LOCAL {
        let model = models::model(data, engine, &settings.local_model)?;
        return Ok(Setup {
            engine: Engine::Local(model),
            language,
        });
    }
    let service =
        Service::find(&settings.provider).ok_or("Choose a supported transcription service.")?;
    let choice = settings
        .cloud
        .get(service.id())
        .cloned()
        .unwrap_or_default();
    let key = secrets::read(service.id())?.ok_or_else(|| {
        format!(
            "Add your {} API key in Settings > Captions & speech, or choose a local model.",
            service.name()
        )
    })?;
    let client = cloud::Client::new(service, &choice, key)?;
    // Services that return text only get word times from the chosen local model, or the
    // built-in one if that isn't available.
    let timer = (!client.times_words()).then(|| {
        models::model(data, engine, &settings.local_model)
            .or_else(|_| models::model(data, engine, models::BUILT_IN))
            .ok()
    });
    Ok(Setup {
        engine: Engine::Cloud(client, timer.flatten()),
        language,
    })
}

/// A short description of the current choice for the captions panel.
pub(super) fn summary(settings: &Settings) -> String {
    if settings.provider == LOCAL {
        return format!(
            "{} model on this computer",
            models::name(&settings.local_model)
        );
    }
    let Some(service) = Service::find(&settings.provider) else {
        return "Unknown service".into();
    };
    let model = settings
        .cloud
        .get(service.id())
        .map(|choice| choice.model.trim())
        .filter(|model| !model.is_empty())
        .unwrap_or(service.default_model());
    format!("{} ({model})", service.name())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_codes_are_checked() {
        for code in ["en", "yue", "pt-BR", "zh-Hant"] {
            assert!(valid_language(code), "{code}");
        }
        for code in ["", "EN", "english", "en-", "en-US-x"] {
            assert!(!valid_language(code), "{code}");
        }
    }

    #[test]
    fn unknown_choices_are_rejected_and_defaults_are_local() {
        let settings = Settings::default();
        assert!(validate(&settings).is_ok());
        assert_eq!(summary(&settings), "Base (built in) model on this computer");
        let mut bad = settings.clone();
        bad.provider = "nowhere".into();
        assert!(validate(&bad).is_err());
        let mut bad = settings;
        bad.local_model = "tiny".into();
        assert!(validate(&bad).is_err());
    }

    #[test]
    fn missing_or_damaged_settings_fall_back_to_defaults() {
        let data = std::env::temp_dir().join(format!("shrapwill-stt-{}", std::process::id()));
        fs::create_dir_all(&data).unwrap();
        fs::write(data.join(FILE), b"{not json").unwrap();
        assert_eq!(read(&data), Settings::default());
        fs::write(data.join(FILE), br#"{"provider":"groq"}"#).unwrap();
        let read_back = read(&data);
        assert_eq!(read_back.provider, "groq");
        assert_eq!(read_back.local_model, models::BUILT_IN);
        let _ = fs::remove_dir_all(&data);
    }
}
