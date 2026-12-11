//! The optional AI assistant's connection to the user's chosen model provider.
//!
//! The interface runs the conversation and the tools; this module holds the API
//! keys, sends requests over HTTPS (or to a local server), and streams replies
//! back. Nothing here runs unless the user turns the assistant on and sends a
//! message. Projects and media are never uploaded; only the conversation, tool
//! results and, with the user's permission, preview frames are sent.
mod anthropic;
mod client;
mod gemini;
mod keys;
mod openai;
mod openai_responses;
mod settings;
mod sse;
mod wire;

use crate::state::AppState;
use serde::Serialize;
use settings::{Provider, ProviderInfo, Settings};
use std::collections::BTreeMap;
use tauri::{ipc::Channel, Manager, State};
use wire::{Reply, SendRequest, StreamEvent};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AssistantView {
    settings: Settings,
    providers: Vec<ProviderInfo>,
    /// Which key sources each provider can use. Keys never leave Rust.
    keys: BTreeMap<&'static str, keys::KeySources>,
    efforts: [&'static str; 5],
}

fn view(state: &AppState) -> AssistantView {
    AssistantView {
        settings: settings::read(&state.data),
        providers: Provider::ALL.iter().map(|p| p.info()).collect(),
        keys: Provider::ALL
            .iter()
            .map(|p| (p.id(), keys::sources(*p)))
            .collect(),
        efforts: settings::EFFORTS,
    }
}

fn provider(id: &str) -> Result<Provider, String> {
    Provider::find(id).ok_or_else(|| "Choose a supported AI provider.".into())
}

#[tauri::command]
pub(crate) fn assistant_settings(state: State<AppState>) -> AssistantView {
    view(&state)
}

#[tauri::command]
pub(crate) fn set_assistant_settings(
    state: State<AppState>,
    settings: Settings,
) -> Result<AssistantView, String> {
    settings::write(&state.data, &settings)?;
    Ok(view(&state))
}

#[tauri::command]
pub(crate) fn set_assistant_key(
    state: State<AppState>,
    provider: String,
    key: String,
) -> Result<AssistantView, String> {
    keys::save(self::provider(&provider)?, &key)?;
    Ok(view(&state))
}

#[tauri::command]
pub(crate) fn remove_assistant_key(
    state: State<AppState>,
    provider: String,
) -> Result<AssistantView, String> {
    keys::remove(self::provider(&provider)?)?;
    Ok(view(&state))
}

/// Lists the models the provider offers with the current key.
#[tauri::command]
pub(crate) async fn assistant_models(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        client::models(&settings::read(&app.state::<AppState>().data))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sends a one-line request to check the provider, model and key.
#[tauri::command]
pub(crate) async fn test_assistant(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let current = settings::read(&app.state::<AppState>().data);
        let provider = current.provider()?;
        let request = SendRequest {
            id: uuid::Uuid::new_v4().to_string(),
            system: "Reply with the single word: ready".into(),
            messages: vec![wire::Message {
                role: "user".into(),
                parts: vec![wire::Part::Text {
                    text: "Are you ready?".into(),
                }],
                raw: None,
            }],
            tools: vec![],
        };
        client::send(&current, &request, &|_| {})?;
        Ok(format!(
            "{} answered with {}.",
            provider.name(),
            current.model(provider)?
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sends the conversation and streams the reply's progress over `events`.
#[tauri::command]
pub(crate) async fn assistant_send(
    app: tauri::AppHandle,
    request: SendRequest,
    events: Channel<StreamEvent>,
) -> Result<Reply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let current = settings::read(&app.state::<AppState>().data);
        if !current.enabled {
            return Err("Turn on Henry in Settings > Henry first.".into());
        }
        if !current.allow_footage && has_pictures(&request) {
            return Err("Footage access is off, so pictures cannot be sent.".into());
        }
        client::send(&current, &request, &|event| {
            let _ = events.send(event);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether the conversation carries preview frames, which need footage access.
fn has_pictures(request: &SendRequest) -> bool {
    request
        .messages
        .iter()
        .flat_map(|m| &m.parts)
        .any(|part| match part {
            wire::Part::Image { .. } => true,
            wire::Part::ToolResult { images, .. } => !images.is_empty(),
            _ => false,
        })
}

#[tauri::command]
pub(crate) fn assistant_cancel(id: String) {
    client::cancel(&id);
}
