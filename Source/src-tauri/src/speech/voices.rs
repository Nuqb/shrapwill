//! Voices heard in captions added during this editor session. Their samples stay in
//! memory so the user can still say who is speaking; they are never written to
//! project files. Confirmed samples go to the local voice profiles.

use super::library::{self, Library, Profile, Recognition};
use crate::{session, state::AppState};
use cutline_core::{
    model::{self, CaptionSpeaker, Project, StaticTitle},
    Edit,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::State;

/// Unnamed voices kept for one editor session.
const MAX_VOICES: usize = 500;

#[derive(Default)]
pub(super) struct Heard {
    session: String,
    /// Voice samples by the caption speaker ID their captions carry.
    voices: BTreeMap<String, Vec<f32>>,
}

impl Heard {
    pub(super) fn remember(
        &mut self,
        session: &str,
        voices: impl IntoIterator<Item = (String, Vec<f32>)>,
    ) {
        if self.session != session {
            self.session = session.into();
            self.voices.clear();
        }
        for (id, vector) in voices {
            if self.voices.len() < MAX_VOICES {
                self.voices.insert(id, vector);
            }
        }
    }

    fn get(&self, session: &str, id: &str) -> Option<&Vec<f32>> {
        (self.session == session)
            .then(|| self.voices.get(id))
            .flatten()
    }

    fn forget(&mut self, id: &str) {
        self.voices.remove(id);
    }

    fn prompts(&self, session: &str, library: &Library) -> Vec<VoicePrompt> {
        if self.session != session {
            return Vec::new();
        }
        self.voices
            .iter()
            .map(|(id, vector)| VoicePrompt {
                id: id.clone(),
                suggestion: match library.recognise(vector) {
                    Recognition::Known(profile) | Recognition::Likely(profile) => Some(profile),
                    Recognition::Unknown => None,
                },
            })
            .collect()
    }
}

/// The caption speaker ID of a saved voice.
pub(super) fn voice_id(profile: &str) -> String {
    format!("voice:{profile}")
}

/// The saved voice a caption speaker ID stands for, if it is one.
pub(super) fn profile_of(speaker: &str) -> Option<&str> {
    speaker.strip_prefix("voice:")
}

/// A detected voice the user can name.
#[derive(Serialize)]
pub(crate) struct VoicePrompt {
    id: String,
    /// The saved voice this most likely is.
    suggestion: Option<Profile>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum VoiceAnswer {
    /// The voice belongs to a saved voice profile.
    Profile { id: String },
    /// Save the voice as a new profile with this name.
    New { name: String },
}

/// The voice profile an answer names. A saved voice restyles the captions with its
/// style; a new voice keeps their look and is saved with it.
struct Named {
    profile: Profile,
    new: bool,
}

impl VoiceAnswer {
    fn resolve(
        self,
        state: &AppState,
        current_style: impl FnOnce() -> Result<StaticTitle, String>,
    ) -> Result<Named, String> {
        Ok(match self {
            VoiceAnswer::Profile { id } => Named {
                profile: library::open(state)?.profile(&id)?,
                new: false,
            },
            VoiceAnswer::New { name } => Named {
                profile: Profile {
                    id: model::id(),
                    name: name.trim().into(),
                    style: current_style()?,
                },
                new: true,
            },
        })
    }
}

impl Named {
    fn edit(&self, track_id: String, speaker: &str) -> Edit {
        Edit::SetCaptionSpeaker {
            track_id,
            from: speaker.into(),
            speaker: CaptionSpeaker {
                id: voice_id(&self.profile.id),
                name: self.profile.name.clone(),
            },
            style: (!self.new).then(|| Box::new(self.profile.style.clone())),
        }
    }

    fn save(&self, library: &mut Library, vector: Vec<f32>) -> Result<Profile, String> {
        if self.new {
            library.enroll(self.profile.clone(), vector)
        } else {
            library.learn(&self.profile.id, vector)
        }
    }
}

#[tauri::command]
pub(crate) fn caption_voices(state: State<AppState>) -> Result<Vec<VoicePrompt>, String> {
    let library = library::open(&state)?;
    let session = state.session.lock().unwrap();
    let slot = state.captions.lock().unwrap();
    Ok(slot.voices.prompts(&session.updates.session_id, &library))
}

#[tauri::command]
pub(crate) fn dismiss_caption_voice(state: State<AppState>, speaker: String) {
    state.captions.lock().unwrap().voices.forget(&speaker);
}

/// Names a detected voice: relabels its captions on the track as one undoable edit
/// and adds the sample to the chosen or new voice profile.
#[tauri::command]
pub(crate) fn name_caption_voice(
    app: tauri::AppHandle,
    state: State<AppState>,
    speaker: String,
    track_id: String,
    answer: VoiceAnswer,
    compact: Option<bool>,
) -> Result<serde_json::Value, String> {
    let mut session = state.session.lock().unwrap();
    if state.closing.load(std::sync::atomic::Ordering::Acquire) {
        return Err("The editor is closing.".into());
    }
    let mut slot = state.captions.lock().unwrap();
    let vector = slot
        .voices
        .get(&session.updates.session_id, &speaker)
        .cloned()
        .ok_or("This voice sample is no longer available.")?;
    let named = answer.resolve(&state, || {
        caption_style(&session.editor.project, &track_id, &speaker)
    })?;
    session
        .editor
        .apply_prepared(named.edit(track_id, &speaker), |_| {
            library::change(&state, |library| named.save(library, vector)).map(drop)
        })?;
    slot.voices.forget(&speaker);
    drop(slot);
    session::changed(&app, &mut session).map(|_| session::response(&session, compact))
}

/// The look of the speaker's first caption on the track, saved with a new voice profile.
fn caption_style(project: &Project, track_id: &str, speaker: &str) -> Result<StaticTitle, String> {
    let clip = project
        .tracks
        .iter()
        .filter(|track| track.id == track_id)
        .flat_map(|track| &track.clips)
        .find(|clip| {
            clip.title
                .as_ref()
                .and_then(|title| title.caption.as_ref())
                .is_some_and(|caption| caption.id == speaker)
        })
        .ok_or("No captions on this track have that speaker.")?;
    clip_style(clip).ok_or_else(|| "Select a caption.".into())
}

/// The look of a caption, without its words: what a voice profile made from it keeps.
pub(super) fn clip_style(clip: &model::Clip) -> Option<StaticTitle> {
    let mut title = clip.title.clone()?;
    title.text.clear();
    Some(StaticTitle {
        preset_id: None,
        picture: None,
        title,
        seconds: 5.,
        x: clip.props.x,
        y: clip.props.y,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voices_belong_to_one_session_and_are_bounded() {
        let mut heard = Heard::default();
        heard.remember("a", [("job:0".into(), vec![1., 0.])]);
        assert!(heard.get("a", "job:0").is_some());
        assert!(heard.get("b", "job:0").is_none());
        heard.remember(
            "b",
            (0..MAX_VOICES + 5).map(|i| (format!("job:{i}"), vec![1.])),
        );
        assert!(heard.get("b", "job:0").is_some());
        assert!(heard.get("a", "job:0").is_none() && heard.voices.len() == MAX_VOICES);
        heard.forget("job:0");
        assert!(heard.get("b", "job:0").is_none());
    }
}
