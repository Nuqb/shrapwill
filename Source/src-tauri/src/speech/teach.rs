//! Learns a saved voice from a caption the user gave to that person.
//!
//! When the user corrects who spoke a caption, the audio under it is a confirmed sample of
//! that person's voice. It is added to their voice profile, so later captions recognise
//! them more reliably. Nothing is learned from captions too short to sample.

use super::{
    analysis, engine,
    library::{self, Profile},
    speakers::Sample,
    voices, JobFiles,
};
use crate::state::AppState;
use cutline_core::{
    media,
    model::{self, Project, StaticTitle},
    render::{AudioWindow, CaptionAudio},
};
use tauri::Manager;

/// A sample shorter than this says too little about a voice to learn from.
const LEARNABLE_SECONDS: f64 = 1.;

/// Adds the audio under a caption to the saved voice it is labelled with. Returns the
/// person's name when their voice profile learned from it.
#[tauri::command]
pub(crate) async fn teach_caption_voice(
    app: tauri::AppHandle,
    clip_id: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || teach(&app.state::<AppState>(), &clip_id))
        .await
        .map_err(|e| e.to_string())?
}

/// Saves the voice heard under a caption as a new voice profile with the caption's look,
/// so a speaker named in the transcript is recognised next time.
#[tauri::command]
pub(crate) async fn save_caption_voice(
    app: tauri::AppHandle,
    clip_id: String,
    name: String,
) -> Result<Profile, String> {
    tauri::async_runtime::spawn_blocking(move || enrol(&app.state::<AppState>(), &clip_id, name))
        .await
        .map_err(|e| e.to_string())?
}

/// A caption to sample a voice from: where it is, and whose it is said to be.
struct Lesson {
    /// The saved voice the caption is labelled with, if it is one.
    profile: Option<String>,
    style: Option<StaticTitle>,
    start: i64,
    end: i64,
    audio: CaptionAudio,
}

fn lesson(project: &Project, clip_id: &str) -> Result<Lesson, String> {
    let (_, clip) = project.clip(clip_id).ok_or("Caption not found.")?;
    let speaker = clip.title.as_ref().and_then(|title| title.caption.as_ref());
    Ok(Lesson {
        profile: speaker
            .and_then(|speaker| voices::profile_of(&speaker.id))
            .map(str::to_owned),
        style: voices::clip_style(clip),
        start: clip.start,
        end: clip.start + clip.duration,
        audio: CaptionAudio::new(project, &[])?,
    })
}

fn teach(state: &AppState, clip_id: &str) -> Result<Option<String>, String> {
    let lesson = lesson(&state.session.lock().unwrap().editor.project, clip_id)?;
    let Some(profile) = &lesson.profile else {
        return Ok(None);
    };
    let Some(vector) = voice(state, &lesson)? else {
        return Ok(None);
    };
    let learned = library::change(state, |library| library.learn(profile, vector))?;
    Ok(Some(learned.name))
}

fn enrol(state: &AppState, clip_id: &str, name: String) -> Result<Profile, String> {
    let lesson = lesson(&state.session.lock().unwrap().editor.project, clip_id)?;
    let vector = voice(state, &lesson)?
        .ok_or("There is not enough clear speech in this caption to save a voice from.")?;
    let profile = Profile {
        id: model::id(),
        name,
        style: lesson.style.ok_or("Select a caption.")?,
    };
    library::change(state, |library| library.enroll(profile, vector))
}

/// The voice heard under the caption: its longest stretch of clean speech.
fn voice(state: &AppState, lesson: &Lesson) -> Result<Option<Vec<f32>>, String> {
    let cancel = media::Cancel::default();
    let directory = engine::install(&state.cache, &cancel)?;
    let name = format!("job-{}", model::id());
    let work = JobFiles::create(directory.join(&name))?;
    let processed = lesson.audio.prepare(&state.ffmpeg, &state.cache, &cancel)?;
    lesson.audio.write_window(AudioWindow {
        ffmpeg: &state.ffmpeg,
        output: &work.0.join("window.wav"),
        cancel: &cancel,
        processed: &processed,
        start: lesson.start,
        end: lesson.end.min(lesson.audio.plan.duration),
    })?;
    let (wav, output) = (format!("{name}/window.wav"), format!("{name}/speakers.tsv"));
    engine::run(
        &directory,
        "speaker-analysis.exe",
        &[&wav, &output],
        &cancel,
    )?;
    let (_, samples) = analysis::diarization(&engine::read_output(&directory.join(output))?)?;
    Ok(clearest(samples))
}

fn clearest(samples: Vec<Sample>) -> Option<Vec<f32>> {
    samples
        .into_iter()
        .filter(|sample| sample.seconds >= LEARNABLE_SECONDS)
        .max_by(|a, b| a.seconds.total_cmp(&b.seconds))
        .map(|sample| sample.vector)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_longest_sample_of_at_least_a_second_is_learned() {
        let sample = |seconds: f64, value: f32| Sample {
            turn: 0,
            start: 0.,
            seconds,
            vector: vec![value],
        };
        assert_eq!(clearest(vec![sample(0.6, 1.), sample(0.9, 2.)]), None);
        let samples = vec![sample(1.2, 1.), sample(2.5, 2.), sample(0.4, 3.)];
        assert_eq!(clearest(samples), Some(vec![2.]));
    }
}
