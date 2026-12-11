//! Where the assistant's API key comes from: a key saved for the assistant, the
//! key already saved for caption transcription, or an environment variable.
//! Keys stay in Rust; the interface only learns which sources are available.
use super::settings::{Provider, Settings};
use crate::speech::secrets;
use serde::Serialize;

const NAMESPACE: &str = "Shrapwill assistant";

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeySources {
    pub saved: bool,
    pub captions: bool,
    /// The environment variable holding a key, if any.
    pub environment: Option<&'static str>,
}

pub(crate) fn sources(provider: Provider) -> KeySources {
    KeySources {
        saved: secrets::exists_in(NAMESPACE, provider.id()),
        captions: provider
            .caption_service()
            .is_some_and(|service| secrets::exists_in(secrets::SPEECH, service)),
        environment: environment_key(provider).map(|(name, _)| name),
    }
}

fn environment_key(provider: Provider) -> Option<(&'static str, String)> {
    provider.environment().iter().find_map(|name| {
        std::env::var(name)
            .ok()
            .filter(|value| secrets::clean(value).is_ok())
            .map(|value| (*name, value.trim().to_string()))
    })
}

pub(crate) fn save(provider: Provider, key: &str) -> Result<(), String> {
    secrets::save_in(NAMESPACE, provider.id(), secrets::clean(key)?)
}

pub(crate) fn remove(provider: Provider) -> Result<(), String> {
    secrets::remove_in(NAMESPACE, provider.id())
}

/// The key for a request, following the chosen source or the first available one.
pub(crate) fn resolve(settings: &Settings, provider: Provider) -> Result<Option<String>, String> {
    let source = settings.choice(provider).key_source;
    let saved = || secrets::read_in(NAMESPACE, provider.id());
    let captions = || match provider.caption_service() {
        Some(service) => secrets::read_in(secrets::SPEECH, service),
        None => Ok(None),
    };
    let environment = || Ok::<_, String>(environment_key(provider).map(|(_, key)| key));
    let key = match source.as_str() {
        "saved" => saved()?,
        "captions" => captions()?,
        "environment" => environment()?,
        _ => match saved()? {
            Some(key) => Some(key),
            None => match captions()? {
                Some(key) => Some(key),
                None => environment()?,
            },
        },
    };
    if key.is_none() && provider != Provider::Compatible {
        return Err(format!(
            "Add a {} API key in Settings > Henry.",
            provider.name()
        ));
    }
    Ok(key)
}
