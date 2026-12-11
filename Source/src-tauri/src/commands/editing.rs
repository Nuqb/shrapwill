use crate::{project_store::*, session::*, state::*};
use cutline_core::Edit;
use tauri::State;

#[tauri::command]
pub(crate) async fn retime_clip(
    app: tauri::AppHandle,
    id: String,
    options: cutline_core::media::retime::SpeedOptions,
    ripple: bool,
    workspace: Option<Workspace>,
) -> Result<(), String> {
    let ws = workspace.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        crate::retiming::apply(&app, id, options, ripple, ws)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) fn startup(state: State<AppState>) -> Startup {
    let session = state.session.lock().unwrap();
    Startup {
        snapshot: snapshot(&session),
        recents: recents(&state),
        recovery: state.data.join("recovery.cutline").is_file(),
        encoders: state.encoders.lock().unwrap().clone(),
        version: env!("CARGO_PKG_VERSION").into(),
    }
}
#[tauri::command]
pub(crate) fn edit(
    app: tauri::AppHandle,
    state: State<AppState>,
    operation: Edit,
    workspace: Option<Workspace>,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    let ws = workspace.unwrap_or_default();
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    s.editor_mut(ws)?.apply(operation)?;
    changed_in(&app, &mut s, ws)?;
    response_in(&s, ws, compact)
}
#[tauri::command]
pub(crate) fn history(
    app: tauri::AppHandle,
    state: State<AppState>,
    direction: String,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    if direction == "undo" {
        s.editor.undo()
    } else if direction == "redo" {
        s.editor.redo()
    } else {
        return Err("Unknown history action.".into());
    }
    changed(&app, &mut s).map(|_| response(&s, compact))
}
#[tauri::command]
pub(crate) fn clipboard(
    app: tauri::AppHandle,
    state: State<AppState>,
    direction: String,
    ids: Vec<String>,
    frame: i64,
    target_track: Option<String>,
    workspace: Option<Workspace>,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    let ws = workspace.unwrap_or_default();
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    let selected =
        s.editor_mut(ws)?
            .clipboard_action(&direction, &ids, frame, target_track.as_deref())?;
    changed_in(&app, &mut s, ws)?;
    Ok(serde_json::json!({"snapshot":response_in(&s, ws, compact)?,"selected":selected}))
}
#[tauri::command]
pub(crate) fn editor_snapshot(state: State<AppState>) -> Snapshot {
    snapshot(&state.session.lock().unwrap())
}
pub(crate) fn ensure_editable(state: &AppState) -> Result<(), String> {
    if state.closing.load(std::sync::atomic::Ordering::Acquire) {
        return Err("The editor is closing. Wait for Shrapwill to restart.".into());
    }
    Ok(())
}
