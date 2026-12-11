//! Measures clips' loudness over time and proposes automatic volume changes.
use super::audio::{clip_audio_in, ClipAudio};
use crate::{
    jobs::job,
    state::{AppState, Workspace},
};
use cutline_core::{
    media::{leveling, loudness, Cancel},
    model::keyframes::value_at,
};
use tauri::Manager;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClipLeveling {
    id: String,
    /// Typical loudness (LUFS) at the clip's current volume; `None` when silent.
    typical: Option<f64>,
    /// `[clip-local seconds, dB]` changes; empty when the clip is already even.
    keys: Vec<[f64; 2]>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LevelingReport {
    /// Shared target (LUFS), or `None` when every clip is silent.
    target: Option<f64>,
    clips: Vec<ClipLeveling>,
}

/// Measures each clip after its own effects and volume and proposes changes toward a shared level.
#[tauri::command]
pub(crate) async fn measure_loudness(
    app: tauri::AppHandle,
    ids: Vec<String>,
    workspace: Option<Workspace>,
) -> Result<LevelingReport, String> {
    let ws = workspace.unwrap_or_default();
    if ids.is_empty() || ids.len() > 2000 {
        return Err("Choose between 1 and 2000 clips to analyze.".into());
    }
    let clips = ids
        .iter()
        .map(|id| clip_audio_in(&app, id, ws).map(|clip| (id.clone(), clip)))
        .collect::<Result<Vec<_>, _>>()?;
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    job(
        app,
        "audio",
        "Analyzing audio loudness".into(),
        move |app, cancel, progress| {
            let report = measure_all(&app.state::<AppState>(), &clips, cancel, progress)
                .map(|levels| propose(&clips, levels));
            let outcome = report.as_ref().map(|_| None).map_err(Clone::clone);
            let _ = sender.send(report);
            outcome
        },
    );
    tauri::async_runtime::spawn_blocking(move || receiver.recv().map_err(|e| e.to_string())?)
        .await
        .map_err(|e| e.to_string())?
}

/// Smoothed loudness of every clip, at the volume it currently plays at.
fn measure_all(
    state: &AppState,
    clips: &[(String, ClipAudio)],
    cancel: &Cancel,
    progress: &dyn Fn(f64),
) -> Result<Vec<Vec<f64>>, String> {
    let mut all = Vec::with_capacity(clips.len());
    for (index, (_, clip)) in clips.iter().enumerate() {
        let momentary = loudness::measure(loudness::LoudnessRequest {
            ffmpeg: &state.ffmpeg,
            source: std::path::Path::new(&clip.source),
            source_in: clip.source_in,
            duration: clip.duration,
            settings: &clip.props.audio,
            cancel,
        })?;
        let keys = clip.props.keyframes.as_ref().map(|k| k.gain_db.as_slice());
        let volume = |at: f64| {
            keys.and_then(|k| value_at(k, at))
                .unwrap_or(clip.props.gain_db)
        };
        all.push(leveling::smoothed(&leveling::with_gain(&momentary, volume)));
        progress((index + 1) as f64 / clips.len() as f64);
    }
    Ok(all)
}

fn propose(clips: &[(String, ClipAudio)], levels: Vec<Vec<f64>>) -> LevelingReport {
    let target = leveling::track_target(&levels);
    let clips = clips
        .iter()
        .zip(&levels)
        .map(|((id, clip), levels)| ClipLeveling {
            id: id.clone(),
            typical: leveling::typical(levels),
            keys: target.map_or_else(Vec::new, |t| leveling::envelope(levels, t, clip.duration)),
        })
        .collect();
    LevelingReport { target, clips }
}
