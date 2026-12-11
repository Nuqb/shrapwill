use crate::{
    jobs::job,
    session::{changed, changed_in},
    state::*,
};
use cutline_core::{media, MediaAsset, Project};
use std::sync::atomic::Ordering;
use tauri::Manager;

pub(crate) struct PreviewRequest {
    pub project: Project,
    pub quality: u32,
    pub media_ids: Option<Vec<String>>,
    pub force_proxy: bool,
    /// Refresh thumbnails, filmstrips and waveforms without making playback proxies.
    pub artwork_only: bool,
}
fn still_present(state: &AppState, project: &str, asset: &MediaAsset) -> bool {
    let mut s = state.session.lock().unwrap();
    !state.closing.load(Ordering::Relaxed)
        && s.editor.project.id == project
        && s.projects_mut().any(|p| {
            p.assets
                .iter()
                .any(|a| a.id == asset.id && a.path == asset.path)
        })
}
fn publish(
    app: &tauri::AppHandle,
    request: &PreviewRequest,
    prepared: MediaAsset,
) -> Result<(), String> {
    let state = app.state::<AppState>();
    let mut s = state.session.lock().unwrap();
    if s.editor.project.id != request.project.id {
        return Err("Cancelled".into());
    }
    // Media can be in the user's project, the agent's draft, or both.
    let found: Vec<bool> = s
        .projects_mut()
        .map(|project| store(project, request, &prepared))
        .collect();
    if found.first() == Some(&true) {
        changed(app, &mut s)?;
    }
    if found.get(1) == Some(&true) {
        changed_in(app, &mut s, Workspace::Draft)?;
    }
    Ok(())
}
/// Puts the prepared artwork on the matching asset; false when the project lacks it.
fn store(project: &mut Project, request: &PreviewRequest, prepared: &MediaAsset) -> bool {
    let Some(asset) = project
        .assets
        .iter_mut()
        .find(|a| a.id == prepared.id && a.path == prepared.path)
    else {
        return false;
    };
    let has_proxy = asset
        .preview_path
        .as_ref()
        .is_some_and(|path| path != &asset.path);
    if !request.artwork_only && (request.force_proxy || !has_proxy) {
        asset.preview_path.clone_from(&prepared.preview_path);
    }
    asset.thumbnail_path.clone_from(&prepared.thumbnail_path);
    asset.waveform = prepared.waveform.clone();
    asset.analysis = prepared.analysis.clone();
    true
}
impl PreviewRequest {
    fn label(&self) -> &str {
        let artwork_only = self.artwork_only
            || !self.force_proxy
                && self
                    .assets()
                    .iter()
                    .all(|asset| asset.preview_path.as_deref() == Some(asset.path.as_str()));
        if artwork_only {
            "Preparing thumbnails and waveforms"
        } else {
            "Preparing compatible playback and waveforms"
        }
    }

    fn assets(&self) -> Vec<&MediaAsset> {
        self.project
            .assets
            .iter()
            .filter(|asset| {
                !asset.missing
                    && self
                        .media_ids
                        .as_ref()
                        .is_none_or(|ids| ids.contains(&asset.id))
            })
            .collect()
    }
}
pub(crate) fn start(
    app: tauri::AppHandle,
    request: PreviewRequest,
    import: Option<crate::imports::ImportPreparation>,
) -> String {
    let label = request.label().into();
    job(app, "preview", label, move |app, cancel, progress| {
        let _reservation = import;
        let state = app.state::<AppState>();
        let assets = request.assets();
        for (index, asset) in assets.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("Cancelled".into());
            }
            if !still_present(&state, &request.project.id, asset) {
                continue;
            }
            let mut input = (*asset).clone();
            if request.force_proxy {
                input.preview_path = None;
            }
            let job = media::Preparation {
                ffmpeg: &state.ffmpeg,
                remux_probe: (!request.force_proxy).then_some(&state.ffprobe),
                cache: &state.cache,
                quality: request.quality.clamp(360, 1080),
                cancel,
                progress: &|v| progress((index as f64 + v) / assets.len().max(1) as f64),
                // The timeline fills in as filmstrip chunks and waveform segments finish.
                partial: &|asset| {
                    let _ = publish(app, &request, asset.clone());
                },
            };
            let prepared = if request.artwork_only {
                media::prepare_artwork(&job, input)?
            } else {
                media::prepare_with(&job, input)?
            };
            publish(app, &request, prepared)?;
        }
        super::commands::media::trim_cache(&state);
        Ok(None)
    })
}
