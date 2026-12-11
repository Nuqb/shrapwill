//! Editing entry points used by the AI assistant. They apply the same validated
//! edits as the interface, to the user's project or to the agent's draft.
use super::editing::ensure_editable;
use crate::{session::*, state::*};
use cutline_core::model::agent::{self, edit_doc, EDIT_DOCS, PROPERTY_DOCS};
use cutline_core::Edit;
use serde_json::{json, Value};
use tauri::State;

/// Every edit and clip property, documented for the assistant.
#[tauri::command]
pub(crate) fn assistant_reference() -> Value {
    json!({"edits": EDIT_DOCS, "properties": PROPERTY_DOCS})
}

/// Applies edits in order, stopping at the first one the editor rejects. Edits that
/// need prepared media must go through their dedicated assistant tools.
#[tauri::command]
pub(crate) fn assistant_edits(
    app: tauri::AppHandle,
    state: State<AppState>,
    edits: Vec<Value>,
    workspace: Option<Workspace>,
    compact: Option<bool>,
) -> Result<Value, String> {
    let ws = workspace.unwrap_or_default();
    if edits.is_empty() || edits.len() > 200 {
        return Err("Send between 1 and 200 edits.".into());
    }
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    let mut applied = 0;
    let mut failure = None;
    for (index, value) in edits.into_iter().enumerate() {
        match prepare_edit(value).and_then(|edit| s.editor_mut(ws)?.apply(edit)) {
            Ok(()) => applied += 1,
            Err(message) => {
                failure = Some(json!({"index": index, "message": message}));
                break;
            }
        }
    }
    if applied > 0 {
        changed_in(&app, &mut s, ws)?;
    }
    let snapshot = response_in(&s, ws, compact)?;
    Ok(json!({"applied": applied, "failure": failure, "snapshot": snapshot}))
}

fn prepare_edit(value: Value) -> Result<Edit, String> {
    let edit = agent::normalize_edit(value)?;
    let doc = edit_doc(&edit);
    match doc.tool {
        Some(tool) => Err(format!("Use the {tool} tool for {} edits.", doc.name)),
        None => Ok(edit),
    }
}

/// Changes only the named clip properties (a JSON merge patch).
#[tauri::command]
pub(crate) fn edit_properties_patch(
    app: tauri::AppHandle,
    state: State<AppState>,
    id: String,
    patch: Value,
    workspace: Option<Workspace>,
    compact: Option<bool>,
) -> Result<Value, String> {
    let ws = workspace.unwrap_or_default();
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    let editor = s.editor_mut(ws)?;
    let (_, clip) = editor.project.clip(&id).ok_or("Clip not found.")?;
    let props = agent::apply_properties_patch(&clip.props, &patch)?;
    editor.apply(Edit::Properties { id, props })?;
    changed_in(&app, &mut s, ws)?;
    response_in(&s, ws, compact)
}
