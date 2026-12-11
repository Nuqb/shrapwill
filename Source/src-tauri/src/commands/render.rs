use crate::{jobs::job, state::*};
use cutline_core::{
    media::{ExportKind, ExportSettings},
    render,
};
use std::path::Path;
use tauri::{Manager, State};

#[tauri::command]
pub(crate) fn preview_shape_mask(
    props: cutline_core::Properties,
    media: [u32; 2],
    frame: [u32; 2],
) -> Result<cutline_core::ClipMask, String> {
    let props = props.effective_picture();
    let shape = props
        .shape_mask
        .as_ref()
        .filter(|shape| shape.valid())
        .ok_or("Invalid shape mask.")?;
    if frame.contains(&0) {
        return Err("Invalid canvas dimensions.".into());
    }
    Ok(shape.placed_mask(&props, media.map(f64::from), frame.map(f64::from)))
}

#[tauri::command]
pub(crate) async fn analyze_transition_frame(
    state: State<'_, AppState>,
    frame: render::AnalysisFrame,
) -> Result<serde_json::Value, String> {
    let cache = state.cache.clone();
    tauri::async_runtime::spawn_blocking(move || render::analyze_frame(&cache, frame))
        .await
        .map_err(|e| e.to_string())?
}

/// Builds a sample preset preview. Runs off the window thread: the first preview writes the
/// sample photos into the cache.
#[tauri::command]
pub(crate) async fn preview_preset(
    app: tauri::AppHandle,
    options: render::DemoOptions,
) -> Result<render::RenderPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let settings = {
            let session = state.session.lock().unwrap();
            let project = &session.editor.project;
            cutline_core::Project {
                width: project.width,
                height: project.height,
                fps: project.fps.clone(),
                ..Default::default()
            }
        };
        let plan = render::preset_demo(&settings, &state.cache, options)?;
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

/// Renders a title on its own for the player. Runs off the main thread: the first
/// layered title loads fonts and media from the content pack.
#[tauri::command]
pub(crate) async fn preview_title(
    app: tauri::AppHandle,
    style: String,
    template: Option<Box<cutline_core::TitleTemplate>>,
    preset: Option<Box<cutline_core::StaticTitle>>,
) -> Result<render::RenderPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        // Build with the same defaults and editing rules, outside the user's session/history.
        let project = {
            let session = state.session.lock().unwrap();
            let current = &session.editor.project;
            cutline_core::Project {
                width: current.width,
                height: current.height,
                fps: current.fps.clone(),
                tracks: Vec::new(),
                magnetic_timeline: false,
                ..Default::default()
            }
        };
        let mut editor = cutline_core::Editor::new(project);
        editor.apply(match (preset, template) {
            (Some(preset), _) => cutline_core::Edit::AddCustomTitle {
                track_id: String::new(),
                start: 0,
                preset,
            },
            (None, Some(template)) => cutline_core::Edit::AddTemplateTitle {
                track_id: String::new(),
                start: 0,
                template,
            },
            (None, None) => cutline_core::Edit::AddTitle {
                track_id: String::new(),
                start: 0,
                style,
            },
        })?;
        // Layered titles draw their media layers too, as in export.
        let assets = render::title_template::PackAssets::active(Some(state.ffmpeg.clone()));
        render::prepare_titles_with(&mut editor.project, &state.cache, &assets)?;
        let plan = render::plan(&editor.project, true)?;
        // Animated library samples request frames by clip id just like timeline titles.
        if plan.clips.iter().any(|rc| {
            rc.clip.title.as_ref().is_some_and(|t| t.template.is_some())
                || render::title_template::has_text_motion(&rc.clip)
        }) {
            let mut samples = state.title_samples.lock().unwrap();
            samples.push_back(plan.clone());
            if samples.len() > 4 {
                samples.pop_front();
            }
        }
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TitleFrameRequest {
    clip_id: String,
    draft: Option<cutline_core::Title>,
    /// Frame offset from the clip start.
    frame: i64,
}

/// Preview size for layered titles: the project aspect with the long side at most 960 pixels.
fn title_preview_size(width: u32, height: u32) -> (u32, u32) {
    let scale = (960. / width.max(height) as f64).min(1.);
    let even = |v: u32| ((v as f64 * scale / 2.).round() as u32 * 2).max(2);
    (even(width), even(height))
}

/// Render one title frame without mutating the clip or recording an edit.
#[tauri::command]
pub(crate) async fn preview_title_frame(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    request: TitleFrameRequest,
) -> Result<String, String> {
    let (mut clip, fps, size) = {
        let session = state.session.lock().unwrap();
        let project = &session.editor.project;
        if let Some((_, clip)) = project.clip(&request.clip_id) {
            if clip.title.is_none() {
                return Err("This clip has no title.".into());
            }
            (
                clip.clone(),
                project.fps.fps(),
                title_preview_size(project.width, project.height),
            )
        } else {
            let samples = state.title_samples.lock().unwrap();
            samples
                .iter()
                .find_map(|plan| {
                    let rc = plan.clips.iter().find(|rc| rc.clip.id == request.clip_id)?;
                    Some((
                        rc.clip.clone(),
                        plan.fps.fps(),
                        title_preview_size(plan.width, plan.height),
                    ))
                })
                .ok_or("Clip not found.")?
        }
    };
    let cache = state.cache.join("title-frames");
    let ffmpeg = state.ffmpeg.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        let assets = render::title_template::PackAssets::active(Some(ffmpeg));
        let local = request.frame.clamp(0, clip.duration - 1);
        let draft = request.draft.is_some();
        if let Some(title) = request.draft {
            title.validate()?;
            clip.title = Some(title);
        }
        if draft || render::title_template::has_text_motion(&clip) {
            return render::title_template::clip_preview_frame(
                &clip, fps, local, size, &cache, &assets,
            );
        }
        let template = clip
            .title
            .as_ref()
            .and_then(|t| t.template.as_deref())
            .ok_or("This title has no animated layers.")?;
        let time = render::title_template::template_time(
            template.duration,
            clip.duration as f64 / fps,
            local as f64 / fps,
        );
        let frame = render::title_template::PreviewFrame {
            template,
            time,
            size,
            cache: &cache,
        };
        render::title_template::preview_frame(&frame, &assets)
    })
    .await
    .map_err(|e| e.to_string())??;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Whether an export would replace an existing file, so the dialog can ask first.
#[tauri::command]
pub(crate) fn export_target_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
pub(crate) fn start_export(
    app: tauri::AppHandle,
    state: State<AppState>,
    path: String,
    settings: ExportSettings,
    frames: Option<[i64; 2]>,
) -> Result<String, String> {
    let mut p = state.session.lock().unwrap().editor.project.clone();
    let assets = render::title_template::PackAssets::active(Some(state.ffmpeg.clone()));
    render::prepare_titles_with(&mut p, &state.cache, &assets)?;
    if p.duration() == 0 {
        return Err("Add clips to your timeline before exporting.".into());
    }
    if !state.encoders.lock().unwrap().contains(&settings.encoder) {
        return Err("This encoder is unavailable on your computer.".into());
    }
    let label = match settings.kind() {
        ExportKind::Video => "Exporting your video",
        ExportKind::Audio => "Exporting your audio",
        ExportKind::Image => "Exporting your image",
    };
    Ok(job(
        app,
        "export",
        label.into(),
        move |app, cancel, progress| {
            let state = app.state::<AppState>();
            let [start, end] = frames.unwrap_or([0, p.duration()]);
            render::export_frames(
                &state.ffmpeg,
                &p,
                &settings,
                render::ExportOutput {
                    destination: Path::new(&path),
                    frames: start..end,
                },
                &state.cache,
                cancel,
                progress,
            )?;
            Ok(Some(path))
        },
    ))
}
#[tauri::command]
pub(crate) async fn preview_footage_blur(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    range: u8,
    intensity: u8,
    direction: String,
) -> Result<String, String> {
    if range > 100
        || intensity > 100
        || !matches!(direction.as_str(), "centered" | "forward" | "backward")
    {
        return Err("Invalid motion blur settings".into());
    }
    let mut project = state.session.lock().unwrap().editor.project.clone();
    let clip = project
        .tracks
        .iter_mut()
        .flat_map(|track| &mut track.clips)
        .find(|clip| clip.id == id)
        .ok_or("Clip not found")?;
    let v = &mut clip.props.video;
    v.footage_blur_enabled = true;
    v.blur_range = range;
    v.blur_intensity = intensity;
    v.blur_direction = direction;
    let ffmpeg = state.ffmpeg.clone();
    let cache = state.cache.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        let (track, c) = project.clip(&id).ok_or("Clip not found")?;
        let clip = render::render_clip(&project, track, c, false)?
            .filter(|rc| render::footage_blur::enabled(rc, &project))
            .ok_or("Motion blur is disabled")?;
        render::footage_blur::prepare(&clip, &project, &ffmpeg, &cache, true, &Default::default())
    })
    .await
    .map_err(|e| e.to_string())??;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}
#[tauri::command]
pub(crate) fn render_plan(state: State<AppState>) -> Result<render::RenderPlan, String> {
    render::plan(&state.session.lock().unwrap().editor.project, true)
}
#[tauri::command]
pub(crate) fn clip_lut(state: State<AppState>, id: String) -> Result<Vec<f32>, String> {
    let s = state.session.lock().unwrap();
    let (_, c) = s.editor.project.clip(&id).ok_or("Clip not found.")?;
    Ok(render::color_lut(c))
}

#[tauri::command]
pub(crate) async fn title_motion_strip(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<String, String> {
    let cache = state.cache.join("title-motion-cards");
    let path = tauri::async_runtime::spawn_blocking(move || {
        render::title_template::motion_strip(&id, &cache)
    })
    .await
    .map_err(|e| e.to_string())??;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}
