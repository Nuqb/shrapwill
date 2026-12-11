use crate::state::*;
use cutline_core::render;
use tauri::{Emitter, Manager};

pub(crate) fn snapshot(s: &Session) -> Snapshot {
    snapshot_of(&s.editor, s.path.clone(), &s.updates)
}
fn snapshot_of(
    editor: &cutline_core::Editor,
    path: Option<String>,
    updates: &cutline_core::sync::PublishedState,
) -> Snapshot {
    let (u, r) = editor.history();
    Snapshot {
        project: editor.project.clone(),
        path,
        dirty: editor.dirty,
        revision: editor.revision,
        can_undo: u,
        can_redo: r,
        can_paste: editor.can_paste(),
        render: render::plan(&editor.project, true).ok(),
        session_id: updates.session_id.clone(),
        sequence: updates.sequence,
    }
}
/// The draft's latest snapshot, for the agent; `None` when there is no draft.
pub(crate) fn draft_snapshot(s: &Session) -> Option<Snapshot> {
    let draft = s.draft.as_ref()?;
    Some(snapshot_of(&draft.editor, s.path.clone(), &draft.updates))
}
pub(crate) fn prepare(app: &tauri::AppHandle, s: &mut Session) -> Result<(), String> {
    prepare_project(app, &mut s.editor.project)
}
pub(crate) fn prepare_project(
    app: &tauri::AppHandle,
    project: &mut cutline_core::Project,
) -> Result<(), String> {
    let state = app.state::<AppState>();
    let assets = render::title_template::PackAssets::active(Some(state.ffmpeg.clone()));
    render::prepare_titles_with(project, &state.cache, &assets)?;
    let media = project.assets.iter().flat_map(|a| {
        [
            Some(&a.path),
            a.preview_path.as_ref(),
            a.thumbnail_path.as_ref(),
        ]
        .into_iter()
        .flatten()
        .chain(
            a.analysis
                .filmstrip
                .iter()
                .flat_map(|strip| &strip.chunks)
                .filter(|path| !path.is_empty()),
        )
    });
    let titles = project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter_map(|c| c.title.as_ref().and_then(|t| t.image_path.as_ref()));
    allow_files(app, media.chain(titles))
}
/// Lets the webview load these files. Tauri resolves every new path on disk,
/// which can stall behind a busy drive, so paths allowed before are skipped.
/// Adds paths to the asset protocol scope once per run.
pub(crate) fn allow_files<'a>(
    app: &tauri::AppHandle,
    paths: impl Iterator<Item = &'a String>,
) -> Result<(), String> {
    let state = app.state::<AppState>();
    let fresh: Vec<&String> = {
        let allowed = state.allowed_files.lock().unwrap();
        paths.filter(|path| !allowed.contains(*path)).collect()
    };
    for path in fresh {
        app.asset_protocol_scope()
            .allow_file(path)
            .map_err(|e| e.to_string())?;
        state.allowed_files.lock().unwrap().insert(path.clone());
    }
    Ok(())
}
pub(crate) fn changed(app: &tauri::AppHandle, s: &mut Session) -> Result<(), String> {
    prepare(app, s)?;
    publish(app, s)
}
pub(crate) fn publish(app: &tauri::AppHandle, s: &mut Session) -> Result<(), String> {
    let snap = snapshot(s);
    let update = s.updates.publish(snap);
    app.emit("editor-changed", &update)
        .map_err(|e| e.to_string())?;
    Ok(())
}
/// Prepares and publishes the project in `ws`: the user's on `editor-changed`, the
/// agent's draft on `agent-draft-changed`.
pub(crate) fn changed_in(
    app: &tauri::AppHandle,
    s: &mut Session,
    ws: Workspace,
) -> Result<(), String> {
    match ws {
        Workspace::Main => changed(app, s),
        Workspace::Draft => {
            let path = s.path.clone();
            let draft = s.draft.as_mut().ok_or("No draft")?;
            prepare_project(app, &mut draft.editor.project)?;
            let update = draft
                .updates
                .publish(snapshot_of(&draft.editor, path, &draft.updates));
            app.emit("agent-draft-changed", &update)
                .map_err(|e| e.to_string())?;
            draft_status(app, s)
        }
    }
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DraftStatus {
    pub(crate) active: bool,
    pub(crate) client: Option<String>,
    /// Whether the draft differs from the project it started from.
    pub(crate) changed: bool,
}
pub(crate) fn draft_state(s: &Session) -> DraftStatus {
    DraftStatus {
        active: s.draft.is_some(),
        client: s.draft.as_ref().map(|d| d.client.clone()),
        changed: s.draft.as_ref().is_some_and(|d| d.editor.project != d.base),
    }
}
/// Tells the interface whether an agent's changes are waiting for review.
pub(crate) fn draft_status(app: &tauri::AppHandle, s: &Session) -> Result<(), String> {
    app.emit("agent-draft-status", &draft_state(s))
        .map_err(|e| e.to_string())
}
pub(crate) fn response_in(
    session: &Session,
    ws: Workspace,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    match ws {
        Workspace::Main => Ok(response(session, compact)),
        Workspace::Draft => {
            let updates = &session.draft.as_ref().ok_or("No draft")?.updates;
            Ok(published(updates, compact))
        }
    }
}
pub(crate) fn response(session: &Session, compact: Option<bool>) -> serde_json::Value {
    published(&session.updates, compact)
}
fn published(
    updates: &cutline_core::sync::PublishedState,
    compact: Option<bool>,
) -> serde_json::Value {
    let snap = updates.current().expect("published snapshot");
    if compact == Some(true) {
        serde_json::json!({"updateSequence":snap.sequence,"sessionId":snap.session_id})
    } else {
        serde_json::to_value(snap).expect("serializable editor snapshot")
    }
}
