//! Commands the interface uses to run the bridge and answer calls from outside AI apps.
use super::{bridge, McpState, Request};
use crate::state::AppState;
use cutline_core::model::atomic_write;
use serde_json::Value;
use shrapwill_mcp_bridge::{ServerMessage, BRIDGE_FILE, CATALOG_FILE};
use tauri::{AppHandle, Manager, State};
use tokio::sync::watch;

/// Starts listening (if needed) and publishes the catalog. Returns calls that arrived
/// before the interface was ready, such as when the window reloaded.
#[tauri::command]
pub(crate) fn mcp_start(
    app: AppHandle,
    state: State<AppState>,
    mcp: State<McpState>,
    catalog: Value,
) -> Result<Vec<Request>, String> {
    if !catalog.get("tools").is_some_and(Value::is_array) {
        return Err("The tool catalog is not valid.".into());
    }
    let bytes = serde_json::to_vec_pretty(&catalog).map_err(|e| e.to_string())?;
    atomic_write(&state.data.join(CATALOG_FILE), &bytes)?;
    // A failure shows on the settings page; a copy from earlier still works.
    let _ = super::install::install(&state.data);
    let mut running = mcp.running.lock().unwrap();
    if running.is_none() {
        let pipe = bridge::pipe_name(&state.data);
        let token = bridge::new_token();
        let (stop, stopped) = watch::channel(false);
        bridge::listen(app.clone(), pipe.clone(), token.clone(), stopped).map_err(|error| {
            format!("Could not start the connection for other AI apps ({error}). Is another copy of Shrapwill open?")
        })?;
        let info = bridge::bridge_info(pipe, token, app.package_info().version.to_string());
        let bytes = serde_json::to_vec_pretty(&info).map_err(|e| e.to_string())?;
        atomic_write(&state.data.join(BRIDGE_FILE), &bytes)?;
        *running = Some(stop);
    }
    let calls = mcp.calls.lock().unwrap();
    Ok(calls.values().map(|call| call.request.clone()).collect())
}

/// Stops listening, ends calls in progress and removes the files outside apps read.
#[tauri::command]
pub(crate) fn mcp_stop(state: State<AppState>, mcp: State<McpState>) {
    if let Some(stop) = mcp.running.lock().unwrap().take() {
        let _ = stop.send(true);
    }
    for (_, call) in mcp.calls.lock().unwrap().drain() {
        let _ = call.out.send(ServerMessage::Result {
            id: call.id,
            text: "The user turned off access for other AI apps in Shrapwill.".into(),
            images: vec![],
            is_error: true,
        });
    }
    let _ = std::fs::remove_file(state.data.join(BRIDGE_FILE));
    let _ = std::fs::remove_file(state.data.join(CATALOG_FILE));
}

/// Sends a call's result back to the AI app.
#[tauri::command]
pub(crate) fn mcp_reply(
    mcp: State<McpState>,
    key: String,
    text: String,
    images: Vec<String>,
    is_error: bool,
) {
    if let Some(call) = mcp.calls.lock().unwrap().remove(&key) {
        let _ = call.out.send(ServerMessage::Result {
            id: call.id,
            text,
            images,
            is_error,
        });
    }
}

/// Tells the AI app how a long call is going, which also keeps it from timing out.
#[tauri::command]
pub(crate) fn mcp_progress(mcp: State<McpState>, key: String, text: String) {
    if let Some(call) = mcp.calls.lock().unwrap().get(&key) {
        let _ = call.out.send(ServerMessage::Progress {
            id: call.id.clone(),
            text,
        });
    }
}

/// Brings the window forward when an outside AI app needs the user's approval.
#[tauri::command]
pub(crate) fn mcp_attention(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
}

/// The AI apps Shrapwill can be added to, and a config for any other app.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClientsView {
    /// shrapwill-mcp.exe, when it could be put in place.
    server: Option<String>,
    /// Why it could not.
    problem: Option<String>,
    clients: Vec<super::clients::ClientStatus>,
    snippet: String,
    /// The terminal command that adds Shrapwill to Claude Code.
    claude_command: String,
}

fn clients_view(data: &std::path::Path) -> ClientsView {
    let installed = super::install::install(data);
    let shown = super::install::server_path(data);
    let server = installed.as_ref().ok();
    ClientsView {
        server: server.map(|s| s.to_string_lossy().into()),
        problem: installed.as_ref().err().cloned(),
        clients: super::clients::statuses(
            &super::clients::Env::current(),
            server.map(|s| s.as_path()),
        ),
        snippet: super::clients::snippet(&shown),
        claude_command: super::clients::claude_command(&shown),
    }
}

#[tauri::command]
pub(crate) async fn mcp_clients(state: State<'_, AppState>) -> Result<ClientsView, String> {
    let data = state.data.clone();
    tauri::async_runtime::spawn_blocking(move || clients_view(&data))
        .await
        .map_err(|e| e.to_string())
}

/// Adds Shrapwill to an AI app's settings, or removes it.
#[tauri::command]
pub(crate) async fn mcp_change_client(
    state: State<'_, AppState>,
    id: String,
    add: bool,
) -> Result<ClientsView, String> {
    let data = state.data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let server = if add {
            Some(super::install::install(&data)?)
        } else {
            None
        };
        let env = super::clients::Env::current();
        super::clients::change(&env, &id, server.as_deref())?;
        Ok(clients_view(&data))
    })
    .await
    .map_err(|e| e.to_string())?
}
