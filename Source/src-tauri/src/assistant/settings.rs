//! The saved assistant choice: whether it is on, which provider and model, and
//! what it may do. API keys are never stored here (see `keys.rs`).
use crate::speech::cloud::validate_endpoint;
use cutline_core::model::atomic_write;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::Path};

const FILE: &str = "assistant.json";
pub(crate) const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Provider {
    Anthropic,
    OpenAi,
    Gemini,
    Compatible,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderInfo {
    id: &'static str,
    name: &'static str,
    default_model: &'static str,
    key_url: &'static str,
    /// Environment variables checked for an existing key, in order.
    environment: &'static [&'static str],
    /// Whether the key saved for caption transcription can be reused.
    caption_key: bool,
    needs_endpoint: bool,
    key_required: bool,
}

impl Provider {
    pub(crate) const ALL: [Provider; 4] = [
        Self::Anthropic,
        Self::OpenAi,
        Self::Gemini,
        Self::Compatible,
    ];

    pub(crate) fn find(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|p| p.id() == id)
    }

    pub(crate) fn id(self) -> &'static str {
        match self {
            Self::Anthropic => "anthropic",
            Self::OpenAi => "openai",
            Self::Gemini => "gemini",
            Self::Compatible => "compatible",
        }
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Anthropic => "Anthropic Claude",
            Self::OpenAi => "OpenAI",
            Self::Gemini => "Google Gemini",
            Self::Compatible => "Local or OpenAI-compatible",
        }
    }

    /// The suggested model; the others come from the provider's model list.
    pub(crate) fn default_model(self) -> &'static str {
        match self {
            Self::Anthropic => "claude-opus-5-5",
            _ => "",
        }
    }

    pub(crate) fn environment(self) -> &'static [&'static str] {
        match self {
            Self::Anthropic => &["ANTHROPIC_API_KEY"],
            Self::OpenAi => &["OPENAI_API_KEY"],
            Self::Gemini => &["GEMINI_API_KEY", "GOOGLE_API_KEY"],
            Self::Compatible => &[],
        }
    }

    /// The transcription service whose saved key also works here.
    pub(crate) fn caption_service(self) -> Option<&'static str> {
        match self {
            Self::OpenAi => Some("openai"),
            Self::Compatible => Some("custom"),
            _ => None,
        }
    }

    pub(crate) fn default_endpoint(self) -> &'static str {
        match self {
            Self::Anthropic => "https://api.anthropic.com/v1",
            Self::OpenAi => "https://api.openai.com/v1",
            Self::Gemini => "https://generativelanguage.googleapis.com/v1beta",
            Self::Compatible => "http://localhost:11434/v1",
        }
    }

    pub(crate) fn info(self) -> ProviderInfo {
        ProviderInfo {
            id: self.id(),
            name: self.name(),
            default_model: self.default_model(),
            key_url: match self {
                Self::Anthropic => "platform.claude.com/settings/keys",
                Self::OpenAi => "platform.openai.com/api-keys",
                Self::Gemini => "aistudio.google.com/apikey",
                Self::Compatible => "",
            },
            environment: self.environment(),
            caption_key: self.caption_service().is_some(),
            needs_endpoint: self == Self::Compatible,
            key_required: self != Self::Compatible,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Settings {
    pub enabled: bool,
    pub provider: String,
    pub providers: BTreeMap<String, ProviderChoice>,
    /// Lets the assistant send preview frames and fresh transcripts to the provider.
    pub allow_footage: bool,
    /// Pauses for approval before saving, exporting, opening projects and settings changes.
    pub confirm_risky: bool,
    /// Most tool steps in one request.
    pub max_steps: u32,
    /// Reasoning effort for providers that support it.
    pub effort: String,
    /// Lets outside AI apps (Claude, Codex, Cursor...) use Shrapwill through MCP.
    pub external_apps: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct ProviderChoice {
    pub model: String,
    /// Only used by the compatible provider; empty uses the default address.
    pub endpoint: String,
    /// `saved`, `captions` or `environment`; empty picks the first available.
    pub key_source: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: Provider::Anthropic.id().into(),
            providers: BTreeMap::new(),
            allow_footage: false,
            confirm_risky: true,
            max_steps: 50,
            effort: "high".into(),
            external_apps: false,
        }
    }
}

impl Settings {
    pub(crate) fn provider(&self) -> Result<Provider, String> {
        Provider::find(&self.provider).ok_or_else(|| "Choose an AI provider in Settings.".into())
    }

    pub(crate) fn choice(&self, provider: Provider) -> ProviderChoice {
        self.providers
            .get(provider.id())
            .cloned()
            .unwrap_or_default()
    }

    /// The chosen model, or the provider's suggestion.
    pub(crate) fn model(&self, provider: Provider) -> Result<String, String> {
        let choice = self.choice(provider);
        let model = if choice.model.is_empty() {
            provider.default_model()
        } else {
            &choice.model
        };
        if model.is_empty() {
            return Err(format!(
                "Choose a {} model in Settings > Henry.",
                provider.name()
            ));
        }
        Ok(model.into())
    }

    /// The service address without a trailing slash.
    pub(crate) fn endpoint(&self, provider: Provider) -> String {
        let choice = self.choice(provider);
        let endpoint = if provider == Provider::Compatible && !choice.endpoint.is_empty() {
            &choice.endpoint
        } else {
            provider.default_endpoint()
        };
        endpoint.trim_end_matches('/').into()
    }
}

pub(crate) fn read(data: &Path) -> Settings {
    fs::read(data.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub(crate) fn write(data: &Path, settings: &Settings) -> Result<(), String> {
    validate(settings)?;
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write(&data.join(FILE), &bytes)
}

fn validate(settings: &Settings) -> Result<(), String> {
    settings.provider()?;
    if !(1..=200).contains(&settings.max_steps) {
        return Err("Choose between 1 and 200 steps per request.".into());
    }
    if !EFFORTS.contains(&settings.effort.as_str()) {
        return Err("Choose a supported effort level.".into());
    }
    for (id, choice) in &settings.providers {
        let provider = Provider::find(id).ok_or("Choose a supported AI provider.")?;
        if choice.model.len() > 120 || choice.model.chars().any(char::is_control) {
            return Err("The model name is too long or contains invalid characters.".into());
        }
        if !["", "saved", "captions", "environment"].contains(&choice.key_source.as_str()) {
            return Err("Choose where the API key comes from.".into());
        }
        if provider == Provider::Compatible && !choice.endpoint.is_empty() {
            validate_endpoint(&choice.endpoint)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_assistant_starts_off_and_cautious() {
        let settings = Settings::default();
        assert!(!settings.enabled);
        assert!(!settings.allow_footage);
        assert!(settings.confirm_risky);
        assert!(!settings.external_apps);
        assert_eq!(
            settings.model(Provider::Anthropic).unwrap(),
            "claude-opus-5-5"
        );
        assert!(settings.model(Provider::OpenAi).is_err());
    }

    #[test]
    fn settings_are_validated() {
        let mut settings = Settings::default();
        assert!(validate(&settings).is_ok());
        settings.max_steps = 0;
        assert!(validate(&settings).is_err());
        settings.max_steps = 20;
        settings.providers.insert(
            "compatible".into(),
            ProviderChoice {
                endpoint: "http://example.com/v1".into(),
                ..Default::default()
            },
        );
        assert!(validate(&settings).is_err());
        settings.providers.insert(
            "compatible".into(),
            ProviderChoice {
                endpoint: "http://localhost:1234/v1/".into(),
                ..Default::default()
            },
        );
        assert!(validate(&settings).is_ok());
        assert_eq!(
            settings.endpoint(Provider::Compatible),
            "http://localhost:1234/v1"
        );
        settings.provider = "unknown".into();
        assert!(validate(&settings).is_err());
    }
}
