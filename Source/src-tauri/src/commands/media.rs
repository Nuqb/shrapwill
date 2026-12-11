use crate::{jobs::job, session::*, state::*};
use cutline_core::{
    media::{self},
    Edit,
};
use std::path::{Path, PathBuf};
use tauri::{Manager, State};

#[tauri::command]
pub(crate) fn import_media(
    app: tauri::AppHandle,
    paths: Vec<String>,
    quality: u32,
    workspace: Option<Workspace>,
) -> Result<String, String> {
    if paths.is_empty() || paths.len() > 200 {
        return Err("Choose between 1 and 200 files per import.".into());
    }
    crate::imports::start(app, paths, quality, workspace.unwrap_or_default())
}
#[tauri::command]
pub(crate) fn prepare_preview(
    app: tauri::AppHandle,
    state: State<AppState>,
    quality: u32,
    media_ids: Option<Vec<String>>,
    skip_importing: Option<bool>,
    workspace: Option<Workspace>,
) -> Result<String, String> {
    prepare_requested(
        app,
        &state,
        Requested {
            quality,
            ids: media_ids,
            skip_importing: skip_importing == Some(true),
            artwork_only: false,
            workspace: workspace.unwrap_or_default(),
        },
    )
}
#[tauri::command]
pub(crate) fn prepare_compatible_preview(
    app: tauri::AppHandle,
    state: State<AppState>,
    quality: u32,
    media_ids: Option<Vec<String>>,
) -> String {
    crate::preview_jobs::start(
        app,
        crate::preview_jobs::PreviewRequest {
            project: state.session.lock().unwrap().editor.project.clone(),
            quality,
            media_ids,
            force_proxy: true,
            artwork_only: false,
        },
        None,
    )
}
/// Regenerates timeline artwork (filmstrip, waveform) for media prepared by
/// an older version, without transcoding playback proxies.
#[tauri::command]
pub(crate) fn prepare_media_artwork(
    app: tauri::AppHandle,
    state: State<AppState>,
    quality: u32,
    media_ids: Vec<String>,
    skip_importing: Option<bool>,
) -> Result<String, String> {
    prepare_requested(
        app,
        &state,
        Requested {
            quality,
            ids: Some(media_ids),
            skip_importing: skip_importing == Some(true),
            artwork_only: true,
            workspace: Workspace::Main,
        },
    )
}

struct Requested {
    quality: u32,
    ids: Option<Vec<String>>,
    skip_importing: bool,
    artwork_only: bool,
    workspace: Workspace,
}
fn prepare_requested(
    app: tauri::AppHandle,
    state: &AppState,
    request: Requested,
) -> Result<String, String> {
    let Requested {
        quality,
        mut ids,
        skip_importing,
        artwork_only,
        workspace,
    } = request;
    let s = state.session.lock().unwrap();
    let editor = s.editor_in(workspace)?;
    let session = s.session_id(workspace)?;
    if let Some(requested) = ids.as_mut().filter(|_| skip_importing) {
        let pending = state.preparing_imports.lock().unwrap();
        requested.retain(|id| {
            editor
                .project
                .assets
                .iter()
                .find(|a| &a.id == id)
                .is_some_and(|a| {
                    !pending.contains(&crate::imports::ImportKey::new(session, a, quality))
                })
        });
        if requested.is_empty() {
            return Ok(String::new());
        }
    }
    Ok(crate::preview_jobs::start(
        app,
        crate::preview_jobs::PreviewRequest {
            project: editor.project.clone(),
            quality,
            media_ids: ids,
            force_proxy: false,
            artwork_only,
        },
        None,
    ))
}
pub(crate) fn trim_cache(state: &AppState) {
    trim_cache_protecting(state, &[]);
}
pub(crate) fn trim_cache_protecting(state: &AppState, extra: &[PathBuf]) {
    let s = state.session.lock().unwrap();
    let mut protected = s
        .editor
        .project
        .assets
        .iter()
        .filter_map(|a| a.preview_path.as_ref().map(PathBuf::from))
        .collect::<Vec<_>>();
    let project = &s.editor.project;
    for c in project
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter(|c| c.props.audio.needs_processing())
    {
        let Some(asset) = project
            .assets
            .iter()
            .find(|a| Some(&a.id) == c.media_id.as_ref())
        else {
            continue;
        };
        if let Ok(path) = media::audio::cache_path(
            Path::new(&asset.path),
            (c.source_in, project.fps.seconds(c.duration)),
            &c.props.audio,
            &state.cache,
        ) {
            protected.push(path);
        }
    }
    protected.extend_from_slice(extra);
    drop(s);
    media::evict_cache(&state.cache, &protected, 10 * 1024 * 1024 * 1024);
}
#[tauri::command]
pub(crate) fn relink_media(
    app: tauri::AppHandle,
    state: State<AppState>,
    media_id: String,
    path: String,
    quality: u32,
    workspace: Option<Workspace>,
) -> Result<String, String> {
    let ws = workspace.unwrap_or_default();
    let projectid = state
        .session
        .lock()
        .unwrap()
        .editor_in(ws)?
        .project
        .id
        .clone();
    Ok(job(
        app,
        "relink",
        "Relinking media".into(),
        move |app, cancel, progress| {
            let state = app.state::<AppState>();
            let a = media::probe(&state.ffprobe, Path::new(&path), cancel)?;
            let asset = media::prepare(
                &state.ffmpeg,
                &state.cache,
                a,
                quality.clamp(360, 1080),
                cancel,
                progress,
            )?;
            let mut s = state.session.lock().unwrap();
            let editor = s.editor_mut(ws).map_err(|_| "Cancelled")?;
            if editor.project.id != projectid {
                return Err("Cancelled".into());
            }
            editor.apply(Edit::Relink { media_id, asset })?;
            changed_in(app, &mut s, ws)?;
            Ok(None)
        },
    ))
}
#[tauri::command]
pub(crate) fn sticker_library(
    app: tauri::AppHandle,
) -> Result<Option<crate::stickers::StickerLibrary>, String> {
    crate::stickers::library(&app)
}
/// Adds a library sticker to the project's media and returns its media ID.
#[tauri::command]
pub(crate) async fn import_sticker(
    app: tauri::AppHandle,
    id: String,
    quality: u32,
    workspace: Option<Workspace>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = crate::stickers::sticker_file(&id)?;
        crate::imports::import_now(&app, &path, quality, workspace.unwrap_or_default())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) fn template_library() -> Result<crate::templates::TemplateLibrary, String> {
    crate::templates::library()
}
/// Reads a library template and probes its media for the project's shape.
#[tauri::command]
pub(crate) async fn prepare_template(
    app: tauri::AppHandle,
    id: String,
) -> Result<crate::templates::PreparedTemplate, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let size = {
            let s = state.session.lock().unwrap();
            (s.editor.project.width, s.editor.project.height)
        };
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        crate::templates::prepare(&state.ffprobe, &cache, &id, size)
    })
    .await
    .map_err(|e| e.to_string())?
}
/// Renders a template on its own, at the project's shape, for the player.
#[tauri::command]
pub(crate) async fn preview_template(
    app: tauri::AppHandle,
    id: String,
) -> Result<cutline_core::render::RenderPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        // Built with the same editing rules, outside the user's session/history.
        let mut project = state.session.lock().unwrap().editor.project.clone();
        project.assets.clear();
        project.tracks.clear();
        project.magnetic_timeline = false;
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        let size = (project.width, project.height);
        let template = crate::templates::prepare(&state.ffprobe, &cache, &id, size)?;
        let mut editor = cutline_core::Editor::new(project);
        editor.apply(cutline_core::Edit::InsertTemplate {
            name: template.name,
            start: 0,
            assets: template.assets,
            layers: template.layers,
        })?;
        let plan = cutline_core::render::plan(&editor.project, true)?;
        for clip in &plan.clips {
            app.asset_protocol_scope()
                .allow_file(&clip.source)
                .map_err(|e| e.to_string())?;
        }
        Ok(plan)
    })
    .await
    .map_err(|e| e.to_string())?
}
/// Imports one chosen file immediately and returns its media ID (used to replace a clip's media).
#[tauri::command]
pub(crate) async fn import_media_now(
    app: tauri::AppHandle,
    path: String,
    quality: u32,
    workspace: Option<Workspace>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::imports::import_now(
            &app,
            Path::new(&path),
            quality,
            workspace.unwrap_or_default(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
