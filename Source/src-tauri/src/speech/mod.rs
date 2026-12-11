mod align;
mod analysis;
pub(crate) mod cloud;
mod engine;
mod estimate;
pub(crate) mod http;
mod library;
mod models;
mod phrases;
pub(crate) mod preferences;
pub(crate) mod secrets;
mod settings;
mod speakers;
pub(crate) mod teach;
mod timing;
mod transcribe;
pub(crate) mod voices;
mod wav;

use self::{
    analysis::{Job, Line, Window},
    library::{LibraryEdit, PublicLibrary},
    speakers::Speakers,
};
use crate::{
    jobs, session,
    state::{AppState, Workspace},
};
use cutline_core::{
    media,
    model::{self, CaptionCue, CaptionPlacement as Placement, StaticTitle},
    render::{AudioWindow, CaptionAudio, RenderPlan},
    Edit,
};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{Manager, State};

/// Caption work for the editor session: the draft being generated and the voices
/// heard in captions already added.
#[derive(Default)]
pub(crate) struct DraftSlot {
    token: String,
    draft: Option<Draft>,
    voices: voices::Heard,
}

impl DraftSlot {
    fn restart(&mut self, token: String) {
        self.token = token;
        self.draft = None;
    }
}

struct Draft {
    session: String,
    selection: Vec<String>,
    plan: RenderPlan,
    lines: Vec<Line>,
    speakers: Speakers,
    /// Whether saved voices are recognised and unknown voices can be named later.
    identify: bool,
}

#[derive(Serialize)]
pub(crate) struct Generation {
    token: String,
    job: String,
}

#[derive(Serialize)]
struct DetectedSpeaker {
    index: usize,
    /// The caption speaker ID: a saved voice's, or one for this generation.
    id: String,
    name: String,
    /// A recognised voice's caption style.
    style: Option<StaticTitle>,
}

#[derive(Serialize)]
pub(crate) struct DraftView {
    lines: Vec<Line>,
    speakers: Vec<DetectedSpeaker>,
}

#[tauri::command]
pub(crate) fn title_library(state: State<AppState>) -> Result<PublicLibrary, String> {
    library::open(&state).map(|library| library.public())
}

#[tauri::command]
pub(crate) fn edit_title_library(
    state: State<AppState>,
    operation: LibraryEdit,
) -> Result<PublicLibrary, String> {
    library::change(&state, |library| {
        library.apply(operation)?;
        Ok(library.public())
    })
}

#[tauri::command]
pub(crate) fn start_captions(
    app: tauri::AppHandle,
    state: State<AppState>,
    selection: Vec<String>,
    identify: Option<bool>,
    speaker_count: Option<usize>,
    workspace: Option<Workspace>,
) -> Result<Generation, String> {
    let ws = workspace.unwrap_or_default();
    let session = state.session.lock().unwrap();
    let audio = CaptionAudio::new(&session.editor_in(ws)?.project, &selection)?;
    let token = model::id();
    state.captions.lock().unwrap().restart(token.clone());
    let generation = token.clone();
    let session_id = session.session_id(ws)?.to_string();
    let job = jobs::job(
        app,
        "captions",
        "Generating captions".into(),
        move |app, cancel, progress| {
            let state = app.state::<AppState>();
            let count = speaker_count.filter(|count| (1..=20).contains(count));
            let (lines, speakers) = generate(&state, &audio, count, cancel, progress)?;
            engine::check_cancel(cancel)?;
            let mut slot = state.captions.lock().unwrap();
            if slot.token != generation {
                return Err("Cancelled".into());
            }
            slot.draft = Some(Draft {
                session: session_id,
                selection,
                plan: audio.plan,
                lines,
                speakers,
                identify: identify.unwrap_or(false),
            });
            Ok(None)
        },
    );
    Ok(Generation { token, job })
}

#[tauri::command]
pub(crate) fn caption_draft(
    state: State<AppState>,
    token: String,
    workspace: Option<Workspace>,
) -> Result<DraftView, String> {
    let session = state.session.lock().unwrap();
    let slot = state.captions.lock().unwrap();
    let draft = current(
        &slot,
        &token,
        session.session_id(workspace.unwrap_or_default())?,
    )?;
    let library = library::open(&state)?;
    let voices: Vec<_> = (draft.speakers.vectors.iter())
        .map(|vector| vector.as_deref().filter(|_| draft.identify))
        .collect();
    let speakers = (library.recognise_all(&voices).into_iter().enumerate())
        .map(|(index, known)| match known {
            Some(profile) => DetectedSpeaker {
                index,
                id: voices::voice_id(&profile.id),
                name: profile.name,
                style: Some(profile.style),
            },
            None => DetectedSpeaker {
                index,
                id: speaker_id(&token, index),
                name: format!("Speaker {}", index + 1),
                style: None,
            },
        })
        .collect();
    Ok(DraftView {
        lines: draft.lines.clone(),
        speakers,
    })
}

#[tauri::command]
pub(crate) fn discard_captions(state: State<AppState>, token: String) {
    let mut slot = state.captions.lock().unwrap();
    if slot.token == token {
        slot.restart(String::new());
    }
}

/// The caption speaker ID of a voice no saved profile matched.
fn speaker_id(token: &str, index: usize) -> String {
    format!("{token}:{index}")
}

#[tauri::command]
pub(crate) async fn apply_captions(
    app: tauri::AppHandle,
    token: String,
    cues: Vec<CaptionCue>,
    placement: Option<Placement>,
    workspace: Option<Workspace>,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    let request = Application {
        token,
        cues,
        placement: placement.unwrap_or_default(),
        workspace: workspace.unwrap_or_default(),
        compact,
    };
    tauri::async_runtime::spawn_blocking(move || apply(&app, request))
        .await
        .map_err(|e| e.to_string())?
}

/// A caption draft to add to the timeline.
struct Application {
    token: String,
    cues: Vec<CaptionCue>,
    placement: Placement,
    workspace: Workspace,
    compact: Option<bool>,
}

/// How many of the cues would overlap a clip already on the track they are going to, so
/// the user can be asked what to do before anything is added.
#[tauri::command]
pub(crate) fn caption_conflicts(
    state: State<AppState>,
    cues: Vec<CaptionCue>,
    placement: Option<Placement>,
    workspace: Option<Workspace>,
) -> Result<usize, String> {
    let placement = placement.unwrap_or_default();
    let session = state.session.lock().unwrap();
    let project = &session.editor_in(workspace.unwrap_or_default())?.project;
    Ok(model::caption_conflicts(project, &cues, &placement))
}

fn apply(app: &tauri::AppHandle, request: Application) -> Result<serde_json::Value, String> {
    let Application {
        token,
        cues,
        placement,
        workspace: ws,
        compact,
    } = request;
    let state = app.state::<AppState>();
    let mut session = state.session.lock().unwrap();
    if state.closing.load(std::sync::atomic::Ordering::Acquire) {
        return Err("The editor is closing.".into());
    }
    let mut slot = state.captions.lock().unwrap();
    let draft = current(&slot, &token, session.session_id(ws)?)?;
    let audio = CaptionAudio::new(&session.editor_in(ws)?.project, &draft.selection)?;
    if audio.plan != draft.plan {
        return Err("The timeline audio changed. Generate captions again.".into());
    }
    let heard = unnamed_voices(draft, &token, &cues);
    let edit = Edit::AddCaptions {
        cues,
        track_id: placement.track_id,
        by_speaker: placement.by_speaker,
        existing: placement.existing,
        speaker_tracks: placement.speaker_tracks,
    };
    session
        .editor_mut(ws)?
        .apply_prepared(edit, |project| session::prepare_project(app, project))?;
    let session_id = session.session_id(ws)?.to_string();
    slot.voices.remember(&session_id, heard);
    slot.restart(String::new());
    drop(slot);
    session::changed_in(app, &mut session, ws)?;
    session::response_in(&session, ws, compact)
}

/// The unrecognised voices that received captions, which can be named afterwards.
fn unnamed_voices(draft: &Draft, token: &str, cues: &[CaptionCue]) -> Vec<(String, Vec<f32>)> {
    if !draft.identify {
        return Vec::new();
    }
    let used: std::collections::HashSet<_> =
        cues.iter().map(|cue| cue.speaker.id.as_str()).collect();
    (draft.speakers.vectors.iter().enumerate())
        .filter_map(|(index, vector)| Some((speaker_id(token, index), vector.clone()?)))
        .filter(|(id, _)| used.contains(id.as_str()))
        .collect()
}

#[tauri::command]
pub(crate) fn export_srt(state: State<AppState>, path: String) -> Result<(), String> {
    let path = Path::new(&path);
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("srt"))
    {
        return Err("Choose a file ending in .srt.".into());
    }
    let session = state.session.lock().unwrap();
    let project = &session.editor.project;
    if project
        .assets
        .iter()
        .any(|asset| media::same_path(path, Path::new(&asset.path)))
    {
        return Err("Choose a subtitle destination outside the project media.".into());
    }
    let subtitle = model::subtitle_text(project)?;
    model::atomic_write(path, subtitle.as_bytes())
}

fn current<'a>(slot: &'a DraftSlot, token: &str, session: &str) -> Result<&'a Draft, String> {
    slot.draft
        .as_ref()
        .filter(|draft| slot.token == token && draft.session == session)
        .ok_or_else(|| "The caption draft is no longer available.".into())
}

/// `count` is the number of people speaking, when the user knows it.
fn generate(
    state: &AppState,
    audio: &CaptionAudio,
    count: Option<usize>,
    cancel: &media::Cancel,
    progress: &dyn Fn(f64),
) -> Result<(Vec<Line>, Speakers), String> {
    let mut speakers = Speakers::default();
    if audio.plan.clips.is_empty() {
        return Ok((Vec::new(), speakers));
    }
    let directory = engine::install(&state.cache, cancel)?;
    let setup = settings::setup(&state.data, &directory)?;
    let name = format!("job-{}", model::id());
    let work = JobFiles::create(directory.join(&name))?;
    let processed = audio.prepare(&state.ffmpeg, &state.cache, cancel)?;
    let context = Windows {
        state,
        audio,
        processed: &processed,
        wav: work.0.join("window.wav"),
        job: Job {
            directory: &directory,
            workspace: &name,
            cancel,
            setup: &setup,
        },
    };
    let lines = context.captions(&mut speakers, count, progress)?;
    Ok((lines, speakers))
}

/// The timeline is heard in windows of about this many seconds.
const WINDOW_SECONDS: f64 = 60.;
/// Each window's audio also holds this much of what comes before and after it.
const OVERLAP_SECONDS: f64 = 2.;
/// More speech than this is too much to caption in one go.
const MAX_WORDS: usize = 300_000;
const MAX_LINES: usize = 20_000;
const TOO_LONG: &str = "Generate captions for a shorter timeline selection.";

/// Captions the timeline audio one window at a time.
struct Windows<'a> {
    state: &'a AppState,
    audio: &'a CaptionAudio,
    processed: &'a std::collections::HashMap<String, PathBuf>,
    wav: PathBuf,
    job: Job<'a>,
}

impl Windows<'_> {
    /// Hears every window, then groups the speakers and builds the captions for the
    /// whole timeline at once. `count` is the number of people speaking, when known.
    fn captions(
        &self,
        speakers: &mut Speakers,
        count: Option<usize>,
        progress: &dyn Fn(f64),
    ) -> Result<Vec<Line>, String> {
        let rate = &self.audio.plan.fps;
        let end = self.audio.plan.duration;
        let mut heard = Vec::new();
        let mut words = 0;
        let (mut start, mut clean) = (0, true);
        while start < end {
            engine::check_cancel(self.job.cancel)?;
            let Some(window) = self.next_window(start, clean) else {
                break;
            };
            self.write(&window)?;
            let found = analysis::analyze(&self.job, &window, rate, speakers)?;
            words += found.heard.words.len();
            if words > MAX_WORDS {
                return Err(TOO_LONG.into());
            }
            heard.push(found.heard);
            (start, clean) = (found.end, found.clean_end);
            progress(start as f64 / end as f64);
        }
        speakers.finish(count);
        let mut lines = timing::lines(heard, speakers, rate, end);
        if lines.len() > MAX_LINES {
            return Err(TOO_LONG.into());
        }
        speakers.number(&mut lines);
        Ok(lines)
    }

    /// Writes the window's audio, with a little of what comes before and after it.
    fn write(&self, window: &Window) -> Result<(), String> {
        let plan = &self.audio.plan;
        self.audio.write_window(AudioWindow {
            ffmpeg: &self.state.ffmpeg,
            output: &self.wav,
            cancel: self.job.cancel,
            processed: self.processed,
            start: window.audio_start,
            end: (window.end + plan.fps.frames(OVERLAP_SECONDS)).min(plan.duration),
        })
    }

    /// The window from `start`, or from the next clip after it. `clean` is whether the
    /// window before ended in a pause.
    fn next_window(&self, start: i64, clean: bool) -> Option<Window> {
        let plan = &self.audio.plan;
        let next = (plan.clips.iter()).find(|clip| clip.clip.start + clip.clip.duration > start)?;
        let begins = start.max(next.clip.start);
        Some(Window {
            audio_start: (begins - plan.fps.frames(OVERLAP_SECONDS)).max(0),
            start: begins,
            end: (begins + plan.fps.frames(WINDOW_SECONDS).max(1)).min(plan.duration),
            final_end: plan.duration,
            clean_start: clean || begins > start,
        })
    }
}

struct JobFiles(PathBuf);
impl JobFiles {
    fn create(path: PathBuf) -> Result<Self, String> {
        fs::create_dir(&path).map_err(|e| e.to_string())?;
        Ok(Self(path))
    }
}
impl Drop for JobFiles {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
