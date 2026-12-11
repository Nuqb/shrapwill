//! Settings commands for transcription: provider, models, language and API keys.

use super::{
    cloud::{self, Service, ServiceInfo},
    models::{self, ModelInfo},
    secrets,
    settings::{self, Settings},
};
use crate::{jobs, state::AppState};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::{Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TranscriptionView {
    settings: Settings,
    summary: String,
    models: Vec<ModelInfo>,
    services: Vec<ServiceInfo>,
    /// Which services have a saved API key. The keys themselves never leave Rust.
    keys: BTreeMap<&'static str, bool>,
}

fn view(state: &AppState) -> TranscriptionView {
    let settings = settings::read(&state.data);
    TranscriptionView {
        summary: settings::summary(&settings),
        settings,
        models: models::list(&state.data),
        services: Service::ALL.iter().map(Service::info).collect(),
        keys: Service::ALL
            .iter()
            .map(|service| (service.id(), secrets::exists(service.id())))
            .collect(),
    }
}

#[tauri::command]
pub(crate) fn transcription_settings(state: State<AppState>) -> TranscriptionView {
    view(&state)
}

#[tauri::command]
pub(crate) fn set_transcription_settings(
    state: State<AppState>,
    settings: Settings,
) -> Result<TranscriptionView, String> {
    settings::write(&state.data, &settings)?;
    Ok(view(&state))
}

#[tauri::command]
pub(crate) fn download_speech_model(app: tauri::AppHandle, id: String) -> Result<String, String> {
    if !models::known(&id) || id == models::BUILT_IN {
        return Err("This speech model can't be downloaded.".into());
    }
    let label = format!("Downloading the {} speech model", models::name(&id));
    Ok(jobs::job(
        app,
        "download",
        label,
        move |app, cancel, progress| {
            let state = app.state::<AppState>();
            models::download(&state.data, &id, cancel, progress).map(|_| None)
        },
    ))
}

#[tauri::command]
pub(crate) fn delete_speech_model(
    state: State<AppState>,
    id: String,
) -> Result<TranscriptionView, String> {
    models::delete(&state.data, &id)?;
    let mut current = settings::read(&state.data);
    if current.local_model == id {
        current.local_model = models::BUILT_IN.into();
        settings::write(&state.data, &current)?;
    }
    Ok(view(&state))
}

#[tauri::command]
pub(crate) fn set_speech_key(
    state: State<AppState>,
    service: String,
    key: String,
) -> Result<TranscriptionView, String> {
    let service = Service::find(&service).ok_or("Choose a supported transcription service.")?;
    secrets::save(service.id(), secrets::clean(&key)?)?;
    Ok(view(&state))
}

#[tauri::command]
pub(crate) fn remove_speech_key(
    state: State<AppState>,
    service: String,
) -> Result<TranscriptionView, String> {
    let service = Service::find(&service).ok_or("Choose a supported transcription service.")?;
    secrets::remove(service.id())?;
    Ok(view(&state))
}

/// Sends a small request to check that the saved key works.
#[tauri::command]
pub(crate) async fn test_speech_key(
    app: tauri::AppHandle,
    service: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let service = Service::find(&service).ok_or("Choose a supported transcription service.")?;
        let current = settings::read(&state.data);
        let choice = current.cloud.get(service.id()).cloned().unwrap_or_default();
        let key = secrets::read(service.id())?.ok_or("Save an API key first.")?;
        cloud::Client::new(service, &choice, key)?.check()?;
        Ok(format!("{} accepted the API key.", service.name()))
    })
    .await
    .map_err(|e| e.to_string())?
}
