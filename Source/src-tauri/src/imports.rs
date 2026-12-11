use crate::{
    jobs::job,
    preview_jobs::{self, PreviewRequest},
    session::changed_in,
    state::*,
};
use cutline_core::media::{self, Cancel};
use std::{
    path::Path,
    sync::{atomic::Ordering, Arc},
};
use tauri::Manager;

#[derive(Clone, Hash, PartialEq, Eq)]
pub(crate) struct ImportKey {
    session: String,
    asset: String,
    path: String,
    quality: u32,
}
impl ImportKey {
    pub(crate) fn new(session: &str, a: &cutline_core::MediaAsset, quality: u32) -> Self {
        Self {
            session: session.to_string(),
            asset: a.id.clone(),
            path: a.path.clone(),
            quality,
        }
    }
}
// Reserve each asset before its first snapshot reaches the UI. The reservation
// follows the background job and is released even if a queued job is cancelled.
pub(crate) struct ImportPreparation {
    app: tauri::AppHandle,
    keys: Vec<ImportKey>,
}
impl ImportPreparation {
    pub(crate) fn new(app: &tauri::AppHandle) -> Self {
        Self {
            app: app.clone(),
            keys: vec![],
        }
    }
    pub(crate) fn reserve(&mut self, key: ImportKey) {
        self.app
            .state::<AppState>()
            .preparing_imports
            .lock()
            .unwrap()
            .insert(key.clone());
        self.keys.push(key);
    }
}
impl Drop for ImportPreparation {
    fn drop(&mut self) {
        let state = self.app.state::<AppState>();
        let mut pending = state.preparing_imports.lock().unwrap();
        for key in &self.keys {
            pending.remove(key);
        }
    }
}
struct ImportBatch<'a> {
    app: &'a tauri::AppHandle,
    project: String,
    cancel: &'a Cancel,
    quality: u32,
    preparation: ImportPreparation,
    workspace: Workspace,
}
struct ImportOutcome {
    ids: Vec<String>,
    errors: Vec<String>,
}
impl ImportBatch<'_> {
    fn prepare(self, ids: Vec<String>) {
        let state = self.app.state::<AppState>();
        let s = state.session.lock().unwrap();
        let Ok(editor) = s.editor_in(self.workspace) else {
            return;
        };
        if ids.is_empty()
            || editor.project.id != self.project
            || self.cancel.load(Ordering::Relaxed)
            || state.closing.load(Ordering::Relaxed)
        {
            return;
        }
        preview_jobs::start(
            self.app.clone(),
            PreviewRequest {
                project: editor.project.clone(),
                quality: self.quality,
                media_ids: Some(ids),
                force_proxy: false,
                artwork_only: false,
            },
            Some(self.preparation),
        );
    }

    fn one(&mut self, path: &str) -> Result<Option<String>, String> {
        let state = self.app.state::<AppState>();
        let ws = self.workspace;
        {
            let s = state.session.lock().unwrap();
            let editor = s.editor_in(ws).map_err(|_| "Cancelled")?;
            if editor.project.id != self.project || self.cancel.load(Ordering::Relaxed) {
                return Err("Cancelled".into());
            }
            if editor
                .project
                .assets
                .iter()
                .any(|a| media::same_path(Path::new(&a.path), Path::new(path)))
            {
                return Ok(None);
            }
        }
        let asset = media::probe(&state.ffprobe, Path::new(path), self.cancel)?;
        let mut s = state.session.lock().unwrap();
        let editor = s.editor_in(ws).map_err(|_| "Cancelled")?;
        if editor.project.id != self.project || self.cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
        if editor.project.assets.iter().any(|a| a.path == asset.path) {
            return Ok(None);
        }
        let id = asset.id.clone();
        let key = ImportKey::new(s.session_id(ws)?, &asset, self.quality);
        let mut project = editor.project.clone();
        project.assets.push(asset);
        s.editor_mut(ws)?.commit(project)?;
        self.preparation.reserve(key);
        changed_in(self.app, &mut s, ws)?;
        Ok(Some(id))
    }
    fn run(&mut self, paths: &[String], progress: &dyn Fn(f64)) -> Result<ImportOutcome, String> {
        let mut ids = vec![];
        let mut errors = vec![];
        for (index, path) in paths.iter().enumerate() {
            match self.one(path) {
                Ok(Some(id)) => ids.push(id),
                Ok(None) => {}
                Err(error) if error == "Cancelled" => return Err(error),
                Err(error) => errors.push(format!(
                    "{}: {error}",
                    Path::new(path)
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                )),
            }
            progress((index + 1) as f64 / paths.len() as f64);
        }
        Ok(ImportOutcome { ids, errors })
    }
}
pub(crate) fn start(
    app: tauri::AppHandle,
    paths: Vec<String>,
    quality: u32,
    workspace: Workspace,
) -> Result<String, String> {
    let project = app
        .state::<AppState>()
        .session
        .lock()
        .unwrap()
        .editor_in(workspace)?
        .project
        .id
        .clone();
    let label = format!(
        "Adding {} file{}",
        paths.len(),
        if paths.len() == 1 { "" } else { "s" }
    );
    Ok(job(app, "import", label, move |app, cancel, progress| {
        let mut batch = ImportBatch {
            app,
            project: project.clone(),
            cancel,
            quality,
            preparation: ImportPreparation::new(app),
            workspace,
        };
        let ImportOutcome { ids, errors } = batch.run(&paths, progress)?;
        batch.prepare(ids);
        if errors.is_empty() {
            Ok(None)
        } else {
            Err(errors.join("\n"))
        }
    }))
}

/// Imports one file immediately and returns its media ID, reusing an existing asset
/// for the same path. Used for library items that are placed right after import.
pub(crate) fn import_now(
    app: &tauri::AppHandle,
    path: &Path,
    quality: u32,
    workspace: Workspace,
) -> Result<String, String> {
    let state = app.state::<AppState>();
    let project = state
        .session
        .lock()
        .unwrap()
        .editor_in(workspace)?
        .project
        .id
        .clone();
    let cancel: Cancel = Arc::new(Default::default());
    let mut batch = ImportBatch {
        app,
        project,
        cancel: &cancel,
        quality,
        preparation: ImportPreparation::new(app),
        workspace,
    };
    let path_text = path.to_string_lossy();
    if let Some(id) = batch.one(&path_text)? {
        batch.prepare(vec![id.clone()]);
        return Ok(id);
    }
    let s = state.session.lock().unwrap();
    s.editor_in(workspace)?
        .project
        .assets
        .iter()
        .find(|a| media::same_path(Path::new(&a.path), path))
        .map(|a| a.id.clone())
        .ok_or_else(|| "The media could not be added to this project.".into())
}
