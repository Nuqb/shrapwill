//! The AI agent's draft: a copy of the project the agent edits while the user keeps
//! editing theirs. The user reviews it and accepts it as one undo step, or discards it.
use super::editing::ensure_editable;
use crate::{session::*, state::*};
use cutline_core::model::merge::{merge, AgentChanges, Merged, Skip};
use cutline_core::{Editor, Project};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;

/// Starts the agent's draft from the user's project, or continues the existing one.
/// A continued draft first takes in what the user changed since it was made.
#[tauri::command]
pub(crate) fn agent_draft_begin(
    app: tauri::AppHandle,
    state: State<AppState>,
    client: String,
) -> Result<Value, String> {
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    let user = s.editor.project.clone();
    let skipped = match s.draft.as_mut() {
        None => {
            s.draft = Some(new_draft(user, client));
            vec![]
        }
        Some(draft) => {
            draft.client = client;
            rebase(draft, user)
        }
    };
    changed_in(&app, &mut s, Workspace::Draft)?;
    Ok(json!({"snapshot": response_in(&s, Workspace::Draft, None)?, "skipped": skipped}))
}

fn new_draft(project: Project, client: String) -> Draft {
    Draft {
        base: project.clone(),
        editor: Editor::new(project),
        updates: Default::default(),
        client,
    }
}

/// Moves the draft onto the user's current project. Changes that conflict with the
/// user's are dropped here, as they would be when accepting.
fn rebase(draft: &mut Draft, user: Project) -> Vec<Skip> {
    if draft.base == user {
        return vec![];
    }
    // An unmergeable draft stays as it is; accepting reports the problem.
    let Ok(Merged {
        project, skipped, ..
    }) = merge(&draft.base, &draft.editor.project, &user)
    else {
        return vec![];
    };
    if draft.editor.commit(project).is_err() {
        return vec![];
    }
    draft.base = user;
    skipped
}

#[tauri::command]
pub(crate) fn agent_draft_snapshot(state: State<AppState>) -> Result<Snapshot, String> {
    draft_snapshot(&state.session.lock().unwrap()).ok_or_else(|| "No draft".into())
}

#[tauri::command]
pub(crate) fn agent_draft_status(state: State<AppState>) -> DraftStatus {
    draft_state(&state.session.lock().unwrap())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Review {
    /// The user's project with the agent's changes, for display only.
    snapshot: Snapshot,
    changes: AgentChanges,
    skipped: Vec<Skip>,
}

/// What accepting would do now, without changing anything.
#[tauri::command]
pub(crate) fn agent_draft_review(
    app: tauri::AppHandle,
    state: State<AppState>,
) -> Result<Option<Review>, String> {
    let s = state.session.lock().unwrap();
    let Some(draft) = s.draft.as_ref() else {
        return Ok(None);
    };
    let Merged {
        mut project,
        changes,
        skipped,
    } = merge(&draft.base, &draft.editor.project, &s.editor.project)?;
    prepare_project(&app, &mut project)?;
    let snapshot = Snapshot {
        render: cutline_core::render::plan(&project, true).ok(),
        project,
        path: s.path.clone(),
        dirty: true,
        revision: s.editor.revision,
        can_undo: false,
        can_redo: false,
        can_paste: false,
        session_id: format!("review-{}", draft.updates.session_id),
        sequence: draft.updates.sequence,
    };
    Ok(Some(Review {
        snapshot,
        changes,
        skipped,
    }))
}

/// Applies the agent's changes to the user's project as one undo step.
#[tauri::command]
pub(crate) fn agent_draft_accept(
    app: tauri::AppHandle,
    state: State<AppState>,
    compact: Option<bool>,
) -> Result<Value, String> {
    let mut s = state.session.lock().unwrap();
    ensure_editable(&state)?;
    let draft = s.draft.as_ref().ok_or("There are no changes to accept.")?;
    let merged = merge(&draft.base, &draft.editor.project, &s.editor.project)?;
    let count = merged.changes.count();
    if count > 0 {
        s.editor.commit(merged.project)?;
    }
    s.draft = None;
    changed(&app, &mut s)?;
    draft_status(&app, &s)?;
    Ok(json!({"applied": count, "skipped": merged.skipped, "snapshot": response(&s, compact)}))
}

#[tauri::command]
pub(crate) fn agent_draft_discard(
    app: tauri::AppHandle,
    state: State<AppState>,
) -> Result<(), String> {
    let mut s = state.session.lock().unwrap();
    s.draft = None;
    draft_status(&app, &s)
}

/// Drops the draft when the user's project is replaced by another one.
pub(crate) fn clear_draft(app: &tauri::AppHandle, s: &mut Session) {
    if s.draft.take().is_some() {
        let _ = draft_status(app, s);
    }
}
