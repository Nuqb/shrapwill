//! Adds bundled library items (music, sound effects, elements, backgrounds) to
//! project media. The file is a verified content-pack blob; the project stores
//! its path like any imported file, so saved projects reopen it directly.
use crate::{
    preview_jobs::{self, PreviewRequest},
    session::{changed_in, response_in},
    state::*,
};
use cutline_core::{content_pack, media, MediaAsset};
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    sync::{atomic::Ordering, Arc},
};
use tauri::Manager;

const MAX_NAME_LENGTH: usize = 120;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AddedContentMedia {
    pub(crate) asset_id: String,
    pub(crate) snapshot: serde_json::Value,
}

#[derive(Deserialize)]
pub(crate) struct ContentMediaRequest {
    pub(crate) sha256: String,
    pub(crate) ext: String,
    pub(crate) name: String,
    pub(crate) quality: u32,
    #[serde(default)]
    pub(crate) workspace: Workspace,
}

/// Library names are display text only; control characters and excess length are removed.
fn display_name(name: &str, path: &Path) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME_LENGTH)
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        path.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    } else {
        cleaned.to_string()
    }
}

fn existing(
    state: &AppState,
    path: &Path,
    ws: Workspace,
) -> Result<Option<AddedContentMedia>, String> {
    let s = state.session.lock().unwrap();
    let found = s
        .editor_in(ws)?
        .project
        .assets
        .iter()
        .find(|a| media::same_path(Path::new(&a.path), path))
        .map(|a| a.id.clone());
    found.map(|id| added(&s, id, ws)).transpose()
}

fn added(s: &Session, asset_id: String, ws: Workspace) -> Result<AddedContentMedia, String> {
    Ok(AddedContentMedia {
        asset_id,
        snapshot: response_in(s, ws, None)?,
    })
}

/// Commits a probed asset unless the same file was added meanwhile; returns its id.
fn commit(
    app: &tauri::AppHandle,
    asset: MediaAsset,
    quality: u32,
    ws: Workspace,
) -> Result<AddedContentMedia, String> {
    let state = app.state::<AppState>();
    let mut s = state.session.lock().unwrap();
    let editor = s.editor_in(ws)?;
    if let Some(found) = editor.project.assets.iter().find(|a| a.path == asset.path) {
        let id = found.id.clone();
        return added(&s, id, ws);
    }
    let id = asset.id.clone();
    let mut preparation = crate::imports::ImportPreparation::new(app);
    let key = crate::imports::ImportKey::new(s.session_id(ws)?, &asset, quality);
    let mut project = editor.project.clone();
    project.assets.push(asset);
    s.editor_mut(ws)?.commit(project)?;
    preparation.reserve(key);
    changed_in(app, &mut s, ws)?;
    preview_jobs::start(
        app.clone(),
        PreviewRequest {
            project: s.editor_in(ws)?.project.clone(),
            quality,
            media_ids: Some(vec![id.clone()]),
            force_proxy: false,
            artwork_only: false,
        },
        Some(preparation),
    );
    added(&s, id, ws)
}

pub(crate) fn add(
    app: &tauri::AppHandle,
    request: ContentMediaRequest,
) -> Result<AddedContentMedia, String> {
    let state = app.state::<AppState>();
    if state.closing.load(Ordering::Acquire) {
        return Err("The editor is closing. Wait for Shrapwill to restart.".into());
    }
    let path = content_pack::active()
        .and_then(|pack| pack.blob_path(&request.sha256, &request.ext))
        .ok_or("This library item is not available because the content library is missing.")?;
    if let Some(found) = existing(&state, &path, request.workspace)? {
        return Ok(found);
    }
    let cancel = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut asset = media::probe(&state.ffprobe, &path, &cancel)?;
    asset.name = display_name(&request.name, &path);
    commit(app, asset, request.quality, request.workspace)
}

#[cfg(test)]
mod tests {
    use super::display_name;
    use std::path::Path;

    #[test]
    fn display_names_drop_control_characters_and_fall_back_to_the_file() {
        let path = Path::new("C:/pack/content/ab/abc.mp3");
        assert_eq!(display_name(" Lofi\u{0007} Morning ", path), "Lofi Morning");
        assert_eq!(display_name("\u{0000}", path), "abc.mp3");
        assert_eq!(display_name(&"x".repeat(500), path).len(), 120);
    }
}
