use super::analysis::{best_match, normalize, similarity, EMBEDDING_MODEL};
use crate::state::AppState;
use cutline_core::model::{self, StaticTitle};
use serde::{Deserialize, Serialize};
use std::{fs, io::Read, path::Path};

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum PresetKind {
    Title,
    Caption,
    /// A voice profile's caption text, listed with the titles. It is not stored: it
    /// follows the profile.
    Voice,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Preset {
    pub id: String,
    pub name: String,
    pub kind: PresetKind,
    pub value: StaticTitle,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Profile {
    pub id: String,
    pub name: String,
    pub style: StaticTitle,
}

#[derive(Serialize, Deserialize)]
struct StoredProfile {
    entry: Profile,
    model: String,
    /// The average of `samples`, which recognition compares against.
    vector: Vec<f32>,
    /// Voice samples the user confirmed, oldest first. Profiles saved before
    /// samples were kept have none; their `vector` counts as the first sample.
    #[serde(default)]
    samples: Vec<Vec<f32>>,
}

impl StoredProfile {
    fn new(entry: Profile, vector: Vec<f32>) -> Self {
        Self {
            entry,
            model: EMBEDDING_MODEL.into(),
            vector: vector.clone(),
            samples: vec![vector],
        }
    }

    fn samples(&self) -> usize {
        self.samples.len().max(1)
    }

    /// Adds a confirmed sample and recomputes the average, keeping the enrolment
    /// sample and the most recent confirmations.
    fn learn(&mut self, vector: Vec<f32>) -> Result<(), String> {
        if self.model != EMBEDDING_MODEL {
            *self = Self::new(self.entry.clone(), vector);
            return Ok(());
        }
        if self.samples.is_empty() {
            self.samples.push(self.vector.clone());
        }
        if self.samples.len() >= MAX_SAMPLES {
            self.samples.remove(1);
        }
        self.samples.push(vector);
        self.vector = average(&self.samples).ok_or("This voice sample could not be used.")?;
        Ok(())
    }

    fn forget(&mut self) {
        self.samples.truncate(1);
        if let Some(first) = self.samples.first() {
            self.vector = first.clone();
        }
    }
}

/// Confirmed samples kept per voice profile.
const MAX_SAMPLES: usize = 20;
/// Similarity at which a voice is recognised without asking.
const RECOGNISED: f32 = 0.72;
/// Similarity at which a voice is offered as the likely speaker.
const LIKELY: f32 = 0.55;

fn average(samples: &[Vec<f32>]) -> Option<Vec<f32>> {
    let size = samples.first()?.len();
    let mut sum = vec![0.; size];
    for sample in samples.iter().filter(|sample| sample.len() == size) {
        sum.iter_mut()
            .zip(sample)
            .for_each(|(total, value)| *total += value);
    }
    normalize(sum)
}

/// How a detected voice compares with the saved voice profiles.
pub(super) enum Recognition {
    /// Clearly one saved voice.
    Known(Profile),
    /// Probably this voice; the user is asked to confirm.
    Likely(Profile),
    Unknown,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Library {
    version: u32,
    presets: Vec<Preset>,
    profiles: Vec<StoredProfile>,
}

#[derive(Serialize)]
pub(crate) struct ProfileView {
    #[serde(flatten)]
    entry: Profile,
    samples: usize,
}

#[derive(Serialize)]
pub(crate) struct PublicLibrary {
    presets: Vec<Preset>,
    profiles: Vec<ProfileView>,
    #[serde(rename = "defaultStyle")]
    default_style: StaticTitle,
}

impl Library {
    pub(super) fn public(&self) -> PublicLibrary {
        PublicLibrary {
            presets: (self.presets.iter().cloned())
                .chain(self.profiles.iter().filter_map(voice_title))
                .collect(),
            profiles: self
                .profiles
                .iter()
                .map(|profile| ProfileView {
                    entry: profile.entry.clone(),
                    samples: profile.samples(),
                })
                .collect(),
            default_style: StaticTitle::caption_default(),
        }
    }

    pub(super) fn recognise(&self, vector: &[f32]) -> Recognition {
        let scores = || {
            self.profiles
                .iter()
                .filter(|profile| profile.model == EMBEDDING_MODEL)
                .map(|profile| (&profile.entry, similarity(&profile.vector, vector)))
        };
        if let Some(profile) = best_match(scores(), RECOGNISED) {
            return Recognition::Known(profile.clone());
        }
        scores()
            .filter(|(_, score)| *score >= LIKELY)
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map_or(Recognition::Unknown, |(profile, _)| {
                Recognition::Likely(profile.clone())
            })
    }

    /// The saved voice each detected voice clearly is. A saved voice is one person, so
    /// when several detected voices match it, only the closest keeps it.
    pub(super) fn recognise_all(&self, voices: &[Option<&[f32]>]) -> Vec<Option<Profile>> {
        let known: Vec<_> = voices
            .iter()
            .map(|voice| voice.and_then(|voice| self.known(voice)))
            .collect();
        let closest = |index: usize, (profile, score): &(&Profile, f32)| {
            known.iter().enumerate().all(|(other, entry)| match entry {
                Some((rival, rival_score)) if other != index && rival.id == profile.id => {
                    score > rival_score || (score == rival_score && index < other)
                }
                _ => true,
            })
        };
        known
            .iter()
            .enumerate()
            .map(|(index, entry)| {
                let entry = entry.as_ref().filter(|entry| closest(index, entry))?;
                Some(entry.0.clone())
            })
            .collect()
    }

    /// The saved voice a detected voice clearly is, and how alike they are.
    fn known(&self, vector: &[f32]) -> Option<(&Profile, f32)> {
        let scores = self
            .profiles
            .iter()
            .filter(|profile| profile.model == EMBEDDING_MODEL)
            .map(|profile| (&profile.entry, similarity(&profile.vector, vector)))
            .map(|scored| (scored, scored.1));
        best_match(scores, RECOGNISED)
    }

    pub(super) fn profile(&self, id: &str) -> Result<Profile, String> {
        self.profiles
            .iter()
            .find(|profile| profile.entry.id == id)
            .map(|profile| profile.entry.clone())
            .ok_or_else(|| "Voice profile not found.".into())
    }

    /// Saves a new voice profile from a confirmed sample.
    pub(super) fn enroll(&mut self, profile: Profile, vector: Vec<f32>) -> Result<Profile, String> {
        let profile = Profile {
            name: name(profile.name)?,
            style: caption_style(profile.style)?,
            ..profile
        };
        self.profiles
            .push(StoredProfile::new(profile.clone(), vector));
        Ok(profile)
    }

    /// Adds a sample the user confirmed to a saved voice.
    pub(super) fn learn(&mut self, id: &str, vector: Vec<f32>) -> Result<Profile, String> {
        let profile = self
            .profiles
            .iter_mut()
            .find(|profile| profile.entry.id == id)
            .ok_or("Voice profile not found.")?;
        profile.learn(vector)?;
        Ok(profile.entry.clone())
    }

    pub(super) fn apply(&mut self, edit: LibraryEdit) -> Result<(), String> {
        match edit {
            LibraryEdit::SavePreset {
                name: label,
                kind,
                value,
            } => {
                let value = match kind {
                    PresetKind::Title => value.normalized()?,
                    PresetKind::Caption => caption_style(*value)?,
                    PresetKind::Voice => {
                        return Err("Change a voice profile's text in Voice Profiles.".into())
                    }
                };
                self.presets.push(Preset {
                    id: model::id(),
                    name: name(label)?,
                    kind,
                    value,
                });
            }
            LibraryEdit::RenamePreset { id, name: label } => {
                let preset = self
                    .presets
                    .iter_mut()
                    .find(|preset| preset.id == id)
                    .ok_or("Preset not found.")?;
                preset.name = name(label)?;
            }
            LibraryEdit::DeletePreset { id } => self.presets.retain(|preset| preset.id != id),
            LibraryEdit::ChangeProfile {
                id,
                name: label,
                style,
            } => {
                let profile = self
                    .profiles
                    .iter_mut()
                    .find(|profile| profile.entry.id == id)
                    .ok_or("Voice profile not found.")?;
                profile.entry.name = name(label)?;
                profile.entry.style = caption_style(*style)?;
            }
            LibraryEdit::DeleteProfile { id } => {
                self.profiles.retain(|profile| profile.entry.id != id)
            }
            LibraryEdit::ForgetSamples { id } => self
                .profiles
                .iter_mut()
                .find(|profile| profile.entry.id == id)
                .ok_or("Voice profile not found.")?
                .forget(),
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum LibraryEdit {
    SavePreset {
        name: String,
        kind: PresetKind,
        value: Box<StaticTitle>,
    },
    RenamePreset {
        id: String,
        name: String,
    },
    DeletePreset {
        id: String,
    },
    ChangeProfile {
        id: String,
        name: String,
        style: Box<StaticTitle>,
    },
    DeleteProfile {
        id: String,
    },
    /// Keeps only the sample the profile was saved with.
    ForgetSamples {
        id: String,
    },
}

/// A voice profile's caption text as a title to insert, once it has been changed from the
/// plain caption style. The profile's name stands in for the words.
fn voice_title(profile: &StoredProfile) -> Option<Preset> {
    let entry = &profile.entry;
    let plain = caption_style(StaticTitle::caption_default()).ok()?;
    if entry.style == plain {
        return None;
    }
    let mut value = entry.style.clone();
    value.title.text.clone_from(&entry.name);
    Some(Preset {
        id: format!("voice-{}", entry.id),
        name: entry.name.clone(),
        kind: PresetKind::Voice,
        value,
    })
}

fn name(value: String) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 80 || value.chars().any(char::is_control) {
        return Err("Enter a name between 1 and 80 characters.".into());
    }
    Ok(value.into())
}

fn caption_style(mut value: StaticTitle) -> Result<StaticTitle, String> {
    value.title.text.clear();
    value.normalized()
}

const MAX_LIBRARY_BYTES: u64 = 8 * 1024 * 1024;

fn read(path: &Path) -> Result<Library, String> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Library {
                version: 1,
                presets: vec![],
                profiles: vec![],
            })
        }
        Err(error) => return Err(error.to_string()),
    };
    let mut data = Vec::new();
    file.take(MAX_LIBRARY_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(|e| e.to_string())?;
    if data.len() as u64 > MAX_LIBRARY_BYTES {
        return Err("The local title library is too large.".into());
    }
    let library: Library =
        serde_json::from_slice(&data).map_err(|_| "The local title library could not be read.")?;
    if library.version != 1 {
        return Err("This title library requires a newer version of Shrapwill.".into());
    }
    Ok(library)
}

pub(super) fn open(state: &AppState) -> Result<Library, String> {
    read(&state.data.join("title-library.json"))
}

pub(super) fn change<T>(
    state: &AppState,
    edit: impl FnOnce(&mut Library) -> Result<T, String>,
) -> Result<T, String> {
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(state.data.join("title-library.lock"))
        .map_err(|e| e.to_string())?;
    lock.lock().map_err(|e| e.to_string())?;
    let mut library = open(state)?;
    let result = edit(&mut library)?;
    let payload = serde_json::to_vec(&library).map_err(|e| e.to_string())?;
    if payload.len() as u64 > MAX_LIBRARY_BYTES {
        return Err("The local title library is too large.".into());
    }
    model::atomic_write(&state.data.join("title-library.json"), &payload)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(values: &[f32]) -> Vec<f32> {
        normalize(values.to_vec()).unwrap()
    }

    fn library_with(vector: Vec<f32>) -> (Library, String) {
        let mut library = Library {
            version: 1,
            presets: vec![],
            profiles: vec![],
        };
        let profile = Profile {
            id: "alex".into(),
            name: " Alex ".into(),
            style: StaticTitle::caption_default(),
        };
        let saved = library.enroll(profile, vector).unwrap();
        assert_eq!(saved.name, "Alex");
        (library, saved.id)
    }

    #[test]
    fn profiles_saved_with_one_vector_still_load_and_learn() {
        let (library, _) = library_with(unit(&[1., 0., 0.]));
        let mut json = serde_json::to_value(&library).unwrap();
        json["profiles"][0]
            .as_object_mut()
            .unwrap()
            .remove("samples");
        let mut legacy: Library = serde_json::from_value(json).unwrap();
        assert_eq!(legacy.public().profiles[0].samples, 1);
        legacy.learn("alex", unit(&[0., 1., 0.])).unwrap();
        let profile = &legacy.profiles[0];
        assert_eq!(profile.samples.len(), 2);
        assert!((profile.vector[0] - profile.vector[1]).abs() < 1e-6);
    }

    #[test]
    fn learning_keeps_the_enrolment_sample_and_the_latest_confirmations() {
        let first = unit(&[1., 0.]);
        let (mut library, id) = library_with(first.clone());
        for _ in 0..MAX_SAMPLES + 5 {
            library.learn(&id, unit(&[0., 1.])).unwrap();
        }
        let profile = &library.profiles[0];
        assert_eq!(profile.samples.len(), MAX_SAMPLES);
        assert_eq!(profile.samples[0], first);
        library
            .apply(LibraryEdit::ForgetSamples { id: id.clone() })
            .unwrap();
        assert_eq!(library.profiles[0].vector, first);
        assert!(library.learn("missing", first).is_err());
    }

    #[test]
    fn close_voices_are_recognised_and_near_ones_are_only_suggested() {
        let (library, _) = library_with(unit(&[1., 0.]));
        assert!(matches!(
            library.recognise(&unit(&[1., 0.2])),
            Recognition::Known(_)
        ));
        assert!(matches!(
            library.recognise(&unit(&[1., 1.])),
            Recognition::Likely(_)
        ));
        assert!(matches!(
            library.recognise(&unit(&[0., 1.])),
            Recognition::Unknown
        ));
    }

    #[test]
    fn a_voice_profile_with_its_own_text_is_listed_with_the_titles() {
        let (mut library, id) = library_with(unit(&[1., 0.]));
        assert!(library.public().presets.is_empty());
        let mut style = StaticTitle::caption_default();
        style.title.color = "#ffcc00".into();
        let change = LibraryEdit::ChangeProfile {
            id,
            name: "Alex".into(),
            style: Box::new(style),
        };
        library.apply(change).unwrap();
        let presets = library.public().presets;
        assert_eq!(presets.len(), 1);
        assert!(presets[0].kind == PresetKind::Voice && presets[0].id == "voice-alex");
        assert_eq!(presets[0].value.title.text, "Alex");
        assert_eq!(presets[0].value.title.color, "#ffcc00");
    }

    #[test]
    fn a_saved_voice_is_given_to_only_the_closest_detected_voice() {
        let (library, _) = library_with(unit(&[1., 0.]));
        let (near, nearer, far) = (unit(&[1., 0.3]), unit(&[1., 0.1]), unit(&[0., 1.]));
        let voices = [Some(&near[..]), Some(&nearer[..]), None, Some(&far[..])];
        let names: Vec<_> = (library.recognise_all(&voices).into_iter())
            .map(|profile| profile.map(|profile| profile.name))
            .collect();
        assert_eq!(names, [None, Some("Alex".to_owned()), None, None]);
    }
}
