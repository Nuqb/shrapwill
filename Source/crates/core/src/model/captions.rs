use super::{Project, Title};
use serde::{Deserialize, Serialize};
use std::fmt::Write;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StaticTitle {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<Box<super::TitlePicture>>,
    pub title: Title,
    pub seconds: f64,
    pub x: f64,
    pub y: f64,
}

impl StaticTitle {
    pub fn normalized(mut self) -> Result<Self, String> {
        self.title.image_path = None;
        self.title.caption = None;
        self.validate()?;
        Ok(self)
    }

    pub(super) fn validate(&self) -> Result<(), String> {
        if self.title.image_path.is_some()
            || self.title.caption.is_some()
            || self.title.template.is_some()
            || !(0.001..=86_400.).contains(&self.seconds)
            || !self.x.is_finite()
            || !self.y.is_finite()
        {
            return Err("Invalid static title preset.".into());
        }
        if let Some(picture) = &self.picture {
            picture.validate()?;
        }
        super::validation::validate_title(&self.title)
    }

    pub fn caption_default() -> Self {
        let mut title = Title::preset("quick-text".into());
        title.text.clear();
        title.font_size = 60.;
        title.format.align = "center".into();
        title.format.vertical = Some(0.89);
        title.format.vertical_anchor = super::TitleVerticalAnchor::Bottom;
        title.style = "plain".into();
        title.color = "#ffffff".into();
        title.format.background.enabled = false;
        Self {
            preset_id: None,
            picture: None,
            title,
            seconds: 5.,
            x: 0.,
            y: 0.,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptionSpeaker {
    pub id: String,
    pub name: String,
}

impl CaptionSpeaker {
    pub(super) fn validate(&self) -> Result<(), String> {
        if self.id.is_empty()
            || self.id.len() > 80
            || self.id.chars().any(char::is_control)
            || self.name.trim().is_empty()
            || self.name.chars().count() > 80
            || self.name.chars().any(char::is_control)
        {
            return Err("Enter a valid speaker name.".into());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionCue {
    pub start: i64,
    pub end: i64,
    pub speaker: CaptionSpeaker,
    pub text: String,
    pub style: StaticTitle,
}

impl CaptionCue {
    pub(super) fn validate(&self, end: i64) -> Result<(), String> {
        if self.start < 0 || self.end <= self.start || self.end > end {
            return Err("Caption timing must be within the timeline.".into());
        }
        if self.text.trim().is_empty() || self.text.chars().count() > 2000 {
            return Err("Enter between 1 and 2,000 characters for each caption.".into());
        }
        self.speaker.validate()
    }
}

/// What adding captions does where a new one overlaps a clip already on its track.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ExistingCaptions {
    /// Nothing is added.
    #[default]
    Refuse,
    /// The captions already there are removed. Other clips are never removed.
    Replace,
    /// The new caption is left out.
    Keep,
}

/// Relabels the captions of one speaker on one track.
pub(super) struct SpeakerChange {
    pub track_id: String,
    /// The speaker ID the captions carry now.
    pub from: String,
    pub speaker: CaptionSpeaker,
    /// Applied to every relabelled caption, as when captions are added.
    pub style: Option<StaticTitle>,
}

/// Relabels the speaker's captions and returns the name they had before.
pub(super) fn set_speaker(project: &mut Project, change: SpeakerChange) -> Result<String, String> {
    change.speaker.validate()?;
    let style = change.style.map(StaticTitle::normalized).transpose()?;
    let track = project
        .tracks
        .iter_mut()
        .find(|track| track.id == change.track_id)
        .ok_or("Caption track not found.")?;
    if track.locked {
        return Err("Track locked.".into());
    }
    let mut was = None;
    for clip in &mut track.clips {
        let old = clip
            .title
            .as_ref()
            .and_then(|title| title.caption.as_ref())
            .filter(|old| old.id == change.from);
        if let Some(old) = old {
            was.get_or_insert_with(|| old.name.clone());
            relabel(clip, &change.speaker, style.as_ref());
        }
    }
    was.ok_or_else(|| "No captions on this track have that speaker.".into())
}

/// Gives one caption clip a new speaker, and the style when there is one.
fn relabel(clip: &mut super::Clip, speaker: &CaptionSpeaker, style: Option<&StaticTitle>) {
    let Some(title) = clip.title.as_mut() else {
        return;
    };
    if let Some(style) = style {
        *title = Title {
            text: std::mem::take(&mut title.text),
            ..style.title.clone()
        };
        clip.props.x = style.x;
        clip.props.y = style.y;
        clip.props.video.transform_enabled = true;
    }
    title.caption = Some(speaker.clone());
    title.image_path = None;
}

pub fn subtitle_text(project: &Project) -> Result<String, String> {
    let mut cues: Vec<_> = project
        .tracks
        .iter()
        .filter(|track| track.visible)
        .flat_map(|track| &track.clips)
        .filter_map(|clip| {
            let title = clip.title.as_ref()?;
            title.caption.as_ref()?;
            let text = title
                .text
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            (!text.is_empty()).then_some((clip.start, clip.start + clip.duration, text))
        })
        .collect();
    if cues.is_empty() {
        return Err("There are no visible captions to export.".into());
    }
    cues.sort_by_key(|(start, end, _)| (*start, *end));
    let mut output = String::new();
    for (index, (start, end, text)) in cues.into_iter().enumerate() {
        let start = timestamp(project.fps.seconds(start));
        let end = timestamp(project.fps.seconds(end));
        writeln!(output, "{}\n{start} --> {end}\n{text}\n", index + 1).unwrap();
    }
    Ok(output)
}

fn timestamp(seconds: f64) -> String {
    let millis = (seconds * 1000.).round() as u64;
    let hours = millis / 3_600_000;
    let minutes = millis / 60_000 % 60;
    let seconds = millis / 1000 % 60;
    format!("{hours:02}:{minutes:02}:{seconds:02},{:03}", millis % 1000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Edit, Editor};

    fn captions_editor() -> Editor {
        let project = Project {
            auto_ripple: true,
            magnetic_timeline: true,
            ..Project::default()
        };
        let mut editor = Editor::new(project);
        editor
            .apply(Edit::AddTitle {
                track_id: String::new(),
                start: 0,
                style: "quick-text".into(),
            })
            .unwrap();
        editor
    }

    fn cue() -> CaptionCue {
        CaptionCue {
            start: 12,
            end: 29,
            text: "Hello & welcome\n\nSecond line".into(),
            speaker: CaptionSpeaker {
                id: "local-speaker".into(),
                name: "Alex".into(),
            },
            style: StaticTitle::caption_default(),
        }
    }

    fn animated_picture() -> Box<super::super::TitlePicture> {
        serde_json::from_value(serde_json::json!({
            "scale": 1.2, "rotation": 25, "opacity": 0.8,
            "animationFps": 60,
            "animation": {
                "inPreset": "motion:text:in", "outPreset": "motion:text:out",
                "loopPreset": "motion:text:loop", "keyframe": "local-slide-left",
                "frames": 18, "keyframeFrames": 60
            },
            "keyframes": {"opacity": [{"at": 0.2, "value": 0.5}]}
        }))
        .unwrap()
    }

    #[test]
    fn captions_keep_exact_positions_and_round_trip_as_one_history_edit() {
        let mut editor = captions_editor();
        let before = editor.project.clone();
        editor
            .apply(Edit::AddCaptions {
                speaker_tracks: Default::default(),
                existing: ExistingCaptions::Refuse,
                by_speaker: false,
                track_id: None,
                cues: vec![cue()],
            })
            .unwrap();
        let track = &editor.project.tracks[0];
        assert_eq!(track.name, "Captions");
        assert_eq!((track.clips[0].start, track.clips[0].duration), (12, 17));
        let json = serde_json::to_string(&editor.project).unwrap();
        let loaded: Project = serde_json::from_str(&json).unwrap();
        assert_eq!(loaded, editor.project);
        let output = subtitle_text(&loaded).unwrap();
        assert!(output.contains("Hello & welcome\nSecond line\n"));
        assert!(output.contains(&timestamp(loaded.fps.seconds(12))));
        editor.undo();
        assert_eq!(editor.project, before);
        editor.redo();
        assert_eq!(editor.project, loaded);
    }

    #[test]
    fn generated_captions_use_target_track_style_and_keep_transcript_and_timing() {
        let mut e = captions_editor();
        e.apply(Edit::AddTrack {
            kind: "text".into(),
        })
        .unwrap();
        let track_id = Some(e.project.tracks[0].id.clone());
        let mut preset = StaticTitle::caption_default();
        preset.title.font_size = 16.;
        preset.title.text = "Template sample".into();
        preset.picture = Some(animated_picture());
        e.apply(Edit::SetTextDefault {
            id: track_id.clone().unwrap(),
            apply_existing: false,
            preset: Box::new(preset),
        })
        .unwrap();
        let add = Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing: ExistingCaptions::Refuse,
            by_speaker: false,
            track_id,
            cues: vec![cue()],
        };
        let before = e.project.clone();
        e.apply(add.clone()).unwrap();
        let clip = &e.project.tracks[0].clips[0];
        let title = clip.title.as_ref().unwrap();
        assert_eq!(title.font_size, 16.);
        assert_eq!(clip.props.rotation, 25.);
        assert_eq!(
            clip.props.animation.as_ref().unwrap().keyframe,
            "local-slide-left"
        );
        assert_eq!(title.text, cue().text);
        assert_eq!(title.caption.as_ref(), Some(&cue().speaker));
        assert_eq!((clip.start, clip.duration), (12, 17));
        assert!(e.apply(add).is_err());
        e.undo();
        assert_eq!(e.project, before);
    }

    #[test]
    fn removing_track_animation_preserves_independent_clip_motion() {
        let mut e = captions_editor();
        e.apply(Edit::AddTrack {
            kind: "text".into(),
        })
        .unwrap();
        let id = e.project.tracks[0].id.clone();
        let mut preset = StaticTitle::caption_default();
        preset.picture = Some(animated_picture());
        let set = |preset, apply_existing| Edit::SetTextDefault {
            id: id.clone(),
            preset: Box::new(preset),
            apply_existing,
        };
        e.apply(set(preset, false)).unwrap();
        e.apply(Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing: ExistingCaptions::Refuse,
            by_speaker: false,
            track_id: Some(id.clone()),
            cues: vec![cue()],
        })
        .unwrap();
        let props = &mut e.project.tracks[0].clips[0].props;
        props.animation.as_mut().unwrap().combo_preset = "motion:clip:combo".into();
        let keys = props.keyframes.as_mut().unwrap();
        keys.gain_db.clone_from(&keys.opacity);
        let before = e.project.clone();
        e.apply(set(StaticTitle::caption_default(), true)).unwrap();
        let props = &e.project.tracks[0].clips[0].props;
        let animation = props.animation.as_ref().unwrap();
        assert_eq!(animation.combo_preset, "motion:clip:combo");
        assert!(animation.in_preset.is_empty());
        assert!(animation.keyframe.is_empty());
        let keys = props.keyframes.as_ref().unwrap();
        assert!(keys.opacity.is_empty());
        assert_eq!(keys.gain_db.len(), 1);
        e.undo();
        assert_eq!(e.project, before);
    }

    #[test]
    fn invalid_caption_or_failed_preparation_leaves_history_untouched() {
        let mut editor = captions_editor();
        let before = editor.project.clone();
        let mut invalid = cue();
        invalid.end = -1;
        assert!(editor
            .apply(Edit::AddCaptions {
                speaker_tracks: Default::default(),
                existing: ExistingCaptions::Refuse,
                by_speaker: false,
                track_id: None,
                cues: vec![cue(), invalid]
            })
            .is_err());
        assert!(editor
            .apply_prepared(
                Edit::AddCaptions {
                    speaker_tracks: Default::default(),
                    existing: ExistingCaptions::Refuse,
                    by_speaker: false,
                    track_id: None,
                    cues: vec![cue()]
                },
                |_| Err("No space".into())
            )
            .is_err());
        assert_eq!(editor.project, before);
        assert!(subtitle_text(&editor.project).is_err());
    }

    fn two_speaker_captions() -> (Editor, String) {
        let mut editor = captions_editor();
        let mut other = cue();
        other.start = 30;
        other.end = 40;
        other.text = "Reply".into();
        other.speaker = CaptionSpeaker {
            id: "job:1".into(),
            name: "Speaker 2".into(),
        };
        editor
            .apply(Edit::AddCaptions {
                speaker_tracks: Default::default(),
                existing: ExistingCaptions::Refuse,
                by_speaker: false,
                track_id: None,
                cues: vec![cue(), other],
            })
            .unwrap();
        let track = editor.project.tracks[0].id.clone();
        (editor, track)
    }

    fn speakers(editor: &Editor) -> Vec<(String, String)> {
        editor.project.tracks[0]
            .clips
            .iter()
            .map(|clip| {
                let title = clip.title.as_ref().unwrap();
                (title.caption.clone().unwrap().name, title.text.clone())
            })
            .collect()
    }

    fn spoken(id: &str, name: &str, start: i64) -> CaptionCue {
        CaptionCue {
            start,
            end: start + 10,
            text: format!("{name} speaks"),
            speaker: CaptionSpeaker {
                id: id.into(),
                name: name.into(),
            },
            style: StaticTitle::caption_default(),
        }
    }

    /// An editor with a text track named "alex" whose default text is 16px.
    fn editor_with_alex_track() -> Editor {
        let mut editor = captions_editor();
        let kind = "text".into();
        editor.apply(Edit::AddTrack { kind }).unwrap();
        editor.project.tracks[0].name = "alex".into();
        let mut preset = StaticTitle::caption_default();
        preset.title.font_size = 16.;
        editor
            .apply(Edit::SetTextDefault {
                id: editor.project.tracks[0].id.clone(),
                apply_existing: false,
                preset: Box::new(preset),
            })
            .unwrap();
        editor
    }

    fn track<'a>(editor: &'a Editor, name: &str) -> &'a crate::Track {
        let named = |track: &&crate::Track| track.name == name;
        editor.project.tracks.iter().find(named).unwrap()
    }

    #[test]
    fn each_speaker_gets_the_track_named_after_them_as_one_history_edit() {
        let mut editor = editor_with_alex_track();
        let before = editor.project.clone();
        let mut sam = spoken("job:1", "Sam", 40);
        sam.style.title.color = "#ffcc00".into();
        let cues = vec![
            spoken("voice:alex", "Alex", 12),
            sam,
            spoken("voice:alex", "Alex", 60),
        ];
        let add = |cues| Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing: ExistingCaptions::Refuse,
            track_id: None,
            by_speaker: true,
            cues,
        };
        editor.apply(add(cues.clone())).unwrap();
        // The existing track is found whatever the case of its name, and its default wins.
        let alex = track(&editor, "alex");
        assert_eq!(alex.clips.len(), 2);
        assert!(alex
            .clips
            .iter()
            .all(|clip| clip.title.as_ref().unwrap().font_size == 16.));
        // A speaker without a track gets one, whose default is their caption style.
        let made = &editor.project.tracks[0];
        assert_eq!((made.name.as_str(), made.kind.as_str()), ("Sam", "text"));
        assert_eq!(made.text_default.as_ref().unwrap().title.color, "#ffcc00");
        assert_eq!(made.clips[0].title.as_ref().unwrap().text, "Sam speaks");
        assert_eq!(editor.project.tracks.len(), before.tracks.len() + 1);
        // Captions already at those times are not covered.
        assert!(editor.apply(add(cues)).is_err());
        editor.undo();
        assert_eq!(editor.project, before);
    }

    #[test]
    fn one_track_and_a_track_for_each_speaker_cannot_both_be_chosen() {
        let mut editor = editor_with_alex_track();
        let before = editor.project.clone();
        let both = Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing: ExistingCaptions::Refuse,
            track_id: Some(editor.project.tracks[0].id.clone()),
            by_speaker: true,
            cues: vec![cue()],
        };
        assert!(editor.apply(both).is_err());
        assert_eq!(editor.project, before);
    }

    #[test]
    fn captions_already_there_are_replaced_or_kept_as_asked() {
        let mut editor = editor_with_alex_track();
        let add = |cues, existing| Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing,
            track_id: None,
            by_speaker: true,
            cues,
        };
        let first = vec![
            spoken("voice:alex", "Alex", 12),
            spoken("voice:alex", "Alex", 60),
        ];
        editor.apply(add(first, ExistingCaptions::Refuse)).unwrap();
        let mut again = spoken("voice:alex", "Alex", 15);
        again.text = "Said again".into();
        let next = vec![again, spoken("voice:alex", "Alex", 90)];
        let placement = crate::model::CaptionPlacement {
            by_speaker: true,
            ..Default::default()
        };
        let conflicts = crate::model::caption_conflicts(&editor.project, &next, &placement);
        assert_eq!(conflicts, 1);
        assert!(editor
            .apply(add(next.clone(), ExistingCaptions::Refuse))
            .is_err());
        let texts = |editor: &Editor| -> Vec<(i64, String)> {
            let mut clips: Vec<_> = (track(editor, "alex").clips.iter())
                .map(|clip| (clip.start, clip.title.as_ref().unwrap().text.clone()))
                .collect();
            clips.sort();
            clips
        };
        editor
            .apply(add(next.clone(), ExistingCaptions::Keep))
            .unwrap();
        let kept = texts(&editor);
        assert_eq!(
            kept.iter().map(|(start, _)| *start).collect::<Vec<_>>(),
            [12, 60, 90]
        );
        editor.undo();
        editor.apply(add(next, ExistingCaptions::Replace)).unwrap();
        let replaced = texts(&editor);
        assert_eq!(replaced[0], (15, "Said again".into()));
        assert_eq!(replaced.len(), 3);
        editor.undo();
        assert_eq!(texts(&editor).len(), 2);
    }

    #[test]
    fn a_speaker_goes_to_the_track_chosen_for_them_whatever_it_is_called() {
        let mut editor = editor_with_alex_track();
        let chosen = editor.project.tracks[0].id.clone();
        let tracks = editor.project.tracks.len();
        let add = |track: &str| Edit::AddCaptions {
            speaker_tracks: [("job:1".to_owned(), track.to_owned())].into(),
            existing: ExistingCaptions::Refuse,
            track_id: None,
            by_speaker: true,
            cues: vec![
                spoken("job:1", "Speaker 1", 12),
                spoken("job:2", "Speaker 2", 40),
            ],
        };
        assert!(editor.apply(add("missing")).is_err());
        editor.apply(add(&chosen)).unwrap();
        // The chosen track takes Speaker 1 in its default text; Speaker 2 gets a new track.
        let alex = track(&editor, "alex");
        assert_eq!(alex.clips.len(), 1);
        assert_eq!(alex.clips[0].title.as_ref().unwrap().font_size, 16.);
        assert_eq!(track(&editor, "Speaker 2").clips.len(), 1);
        assert_eq!(editor.project.tracks.len(), tracks + 1);
    }

    fn name_speaker(editor: &mut Editor, name: &str) {
        let track_id = track(editor, "Speaker 1").id.clone();
        editor
            .apply(Edit::SetCaptionSpeaker {
                track_id,
                from: "job:1".into(),
                speaker: CaptionSpeaker {
                    id: format!("voice:{name}"),
                    name: name.into(),
                },
                style: None,
            })
            .unwrap();
    }

    #[test]
    fn naming_a_speaker_renames_their_track_or_joins_the_track_with_that_name() {
        let mut editor = editor_with_alex_track();
        editor
            .apply(Edit::AddCaptions {
                speaker_tracks: Default::default(),
                existing: ExistingCaptions::Refuse,
                track_id: None,
                by_speaker: true,
                cues: vec![spoken("job:1", "Speaker 1", 12)],
            })
            .unwrap();
        let tracks = editor.project.tracks.len();
        name_speaker(&mut editor, "Sam");
        assert_eq!(track(&editor, "Sam").clips.len(), 1);
        assert_eq!(editor.project.tracks.len(), tracks);
        editor.undo();
        // Alex already has a track: the captions move there and take its default text.
        name_speaker(&mut editor, "Alex");
        assert_eq!(editor.project.tracks.len(), tracks - 1);
        let title = track(&editor, "alex").clips[0].title.as_ref().unwrap();
        assert_eq!(
            (title.font_size, title.text.as_str()),
            (16., "Speaker 1 speaks")
        );
        assert_eq!(title.caption.as_ref().unwrap().name, "Alex");
    }

    #[test]
    fn a_speaker_is_renamed_on_every_track_at_once_when_no_track_is_given() {
        let mut editor = captions_editor();
        let add = |cues| Edit::AddCaptions {
            speaker_tracks: Default::default(),
            existing: ExistingCaptions::Refuse,
            track_id: None,
            by_speaker: false,
            cues,
        };
        editor
            .apply(add(vec![spoken("job:1", "Speaker 1", 12)]))
            .unwrap();
        editor
            .apply(add(vec![spoken("job:1", "Speaker 1", 40)]))
            .unwrap();
        let before = editor.project.clone();
        let rename = |from: &str| Edit::SetCaptionSpeaker {
            track_id: String::new(),
            from: from.into(),
            speaker: CaptionSpeaker {
                id: "voice:brox".into(),
                name: "Brox".into(),
            },
            style: None,
        };
        editor.apply(rename("job:1")).unwrap();
        let names: Vec<_> = (editor.project.tracks.iter())
            .flat_map(|track| &track.clips)
            .filter_map(|clip| clip.title.as_ref()?.caption.as_ref())
            .map(|speaker| speaker.name.as_str())
            .collect();
        assert_eq!(names, ["Brox", "Brox"]);
        assert!(editor.apply(rename("nobody")).is_err());
        editor.undo();
        assert_eq!(editor.project, before);
    }

    #[test]
    fn a_caption_given_to_another_speaker_moves_to_their_track_as_one_edit() {
        let mut editor = editor_with_alex_track();
        let cues = vec![
            spoken("job:1", "Speaker 1", 12),
            spoken("job:1", "Speaker 1", 40),
        ];
        editor
            .apply(Edit::AddCaptions {
                speaker_tracks: Default::default(),
                existing: ExistingCaptions::Refuse,
                track_id: None,
                by_speaker: true,
                cues,
            })
            .unwrap();
        let before = editor.project.clone();
        let clip = track(&editor, "Speaker 1").clips[0].clone();
        let mut title = clip.title.clone().unwrap();
        title.caption = Some(CaptionSpeaker {
            id: "voice:alex".into(),
            name: "Alex".into(),
        });
        let respeak = Edit::SetTitle {
            id: clip.id.clone(),
            title,
        };
        editor.apply(respeak).unwrap();
        // It lands on Alex's track in that track's default text; the other caption stays.
        let moved = &track(&editor, "alex").clips[0];
        assert_eq!(
            (moved.id.as_str(), moved.start),
            (clip.id.as_str(), clip.start)
        );
        let title = moved.title.as_ref().unwrap();
        assert_eq!(
            (title.font_size, title.text.as_str()),
            (16., "Speaker 1 speaks")
        );
        assert_eq!(track(&editor, "Speaker 1").clips.len(), 1);
        editor.undo();
        assert_eq!(editor.project, before);
    }

    #[test]
    fn a_shared_caption_track_keeps_its_name_when_a_speaker_is_named() {
        let (mut editor, track_id) = two_speaker_captions();
        editor.project.tracks[0].name = "Speaker 2".into();
        editor
            .apply(Edit::SetCaptionSpeaker {
                track_id,
                from: "job:1".into(),
                speaker: CaptionSpeaker {
                    id: "voice:sam".into(),
                    name: "Sam".into(),
                },
                style: None,
            })
            .unwrap();
        // The other speaker's captions are here too, so this is not Sam's own track.
        assert_ne!(editor.project.tracks[0].name, "Sam");
    }

    #[test]
    fn a_speaker_is_relabelled_and_restyled_on_its_track_as_one_history_edit() {
        let (mut editor, track_id) = two_speaker_captions();
        let before = editor.project.clone();
        let mut style = StaticTitle::caption_default();
        style.title.color = "#ffcc00".into();
        style.title.text = "ignored".into();
        style.x = 0.25;
        editor
            .apply(Edit::SetCaptionSpeaker {
                track_id,
                from: "job:1".into(),
                speaker: CaptionSpeaker {
                    id: "voice:alex".into(),
                    name: "Alex".into(),
                },
                style: Some(Box::new(style)),
            })
            .unwrap();
        assert_eq!(
            speakers(&editor),
            vec![
                ("Alex".into(), "Hello & welcome\n\nSecond line".into()),
                ("Alex".into(), "Reply".into())
            ]
        );
        let relabelled = &editor.project.tracks[0].clips[1];
        assert_eq!(relabelled.title.as_ref().unwrap().color, "#ffcc00");
        assert_eq!(relabelled.props.x, 0.25);
        assert_ne!(editor.project.tracks[0].clips[0].props.x, 0.25);
        editor.undo();
        assert_eq!(editor.project, before);
    }

    #[test]
    fn relabelling_refuses_locked_tracks_unknown_speakers_and_invalid_names() {
        let (mut editor, track_id) = two_speaker_captions();
        let change = |from: &str, name: &str| Edit::SetCaptionSpeaker {
            track_id: track_id.clone(),
            from: from.into(),
            speaker: CaptionSpeaker {
                id: "voice:alex".into(),
                name: name.into(),
            },
            style: None,
        };
        assert!(editor.apply(change("missing", "Alex")).is_err());
        assert!(editor.apply(change("job:1", " ")).is_err());
        editor.project.tracks[0].locked = true;
        let before = editor.project.clone();
        assert!(editor.apply(change("job:1", "Alex")).is_err());
        assert_eq!(editor.project, before);
    }

    #[test]
    fn caption_text_edits_keep_the_speaker_and_reject_invalid_speakers() {
        let (mut editor, _) = two_speaker_captions();
        let clip = editor.project.tracks[0].clips[1].clone();
        let mut title = clip.title.clone().unwrap();
        title.text = "Edited reply".into();
        editor
            .apply(Edit::SetTitle {
                id: clip.id.clone(),
                title: title.clone(),
            })
            .unwrap();
        assert_eq!(
            speakers(&editor)[1],
            ("Speaker 2".into(), "Edited reply".into())
        );
        title.caption = Some(CaptionSpeaker {
            id: String::new(),
            name: "Nobody".into(),
        });
        assert!(editor.apply(Edit::SetTitle { id: clip.id, title }).is_err());
    }

    #[test]
    fn custom_title_copies_text_and_position_without_caption_metadata() {
        let mut editor = captions_editor();
        let mut preset = StaticTitle::caption_default();
        preset.title.text = "Chapter One".into();
        preset.title.caption = Some(cue().speaker);
        preset.x = 0.2;
        preset.seconds = 2.5;
        preset.picture = Some(animated_picture());
        editor
            .apply(Edit::AddCustomTitle {
                track_id: String::new(),
                start: 0,
                preset: Box::new(preset),
            })
            .unwrap();
        let clip = editor
            .project
            .tracks
            .iter()
            .flat_map(|track| &track.clips)
            .find(|clip| clip.name == "Chapter One")
            .unwrap();
        assert_eq!(clip.duration, editor.project.fps.frames(2.5));
        assert_eq!(clip.props.x, 0.2);
        assert_eq!(clip.props.scale, 1.2);
        assert_eq!(clip.props.keyframes.as_ref().unwrap().opacity[0].at, 0.2);
        let animation = clip.props.animation.as_ref().unwrap();
        assert_eq!(animation.in_preset, "motion:text:in");
        assert_eq!(animation.out_preset, "motion:text:out");
        assert_eq!(animation.loop_preset, "motion:text:loop");
        assert_eq!(animation.frames, editor.project.fps.frames(0.3));
        assert_eq!(
            animation.keyframe_frames,
            Some(editor.project.fps.frames(1.))
        );
        assert!(clip.title.as_ref().unwrap().caption.is_none());
    }
}
