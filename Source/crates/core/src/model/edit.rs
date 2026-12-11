use super::{MediaAsset, Properties, Title};
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Edit {
    ProjectSettings {
        width: u32,
        height: u32,
        fps: super::FrameRate,
    },
    Retime {
        id: String,
        asset: MediaAsset,
        #[serde(default)]
        settings: Option<Box<super::SpeedSettings>>,
        ripple: bool,
    },
    SetAutoRipple {
        enabled: bool,
    },
    SetConnectedClips {
        enabled: bool,
    },
    SetMagneticTimeline {
        enabled: bool,
    },
    Rename {
        name: String,
    },
    AddTrack {
        kind: String,
    },
    SetTextDefault {
        id: String,
        preset: Box<super::StaticTitle>,
        #[serde(default)]
        apply_existing: bool,
    },
    DeleteTracks {
        ids: Vec<String>,
    },
    SetTrack {
        id: String,
        name: Option<String>,
        locked: Option<bool>,
        muted: Option<bool>,
        visible: Option<bool>,
    },
    AddClip {
        media_id: String,
        track_id: String,
        start: i64,
    },
    AddTitle {
        track_id: String,
        start: i64,
        style: String,
    },
    AddCustomTitle {
        track_id: String,
        start: i64,
        preset: Box<super::StaticTitle>,
    },
    AddCaptions {
        track_id: Option<String>,
        /// Puts each speaker's captions on the text track named after them, making it
        /// when there is none, instead of on one track.
        #[serde(default)]
        by_speaker: bool,
        /// What to do where a new caption overlaps a clip already on its track.
        #[serde(default)]
        existing: super::ExistingCaptions,
        /// With `by_speaker`, the track chosen for a speaker: speaker id to track id.
        /// Speakers left out go to the track with their name.
        #[serde(default)]
        speaker_tracks: std::collections::BTreeMap<String, String>,
        cues: Vec<super::CaptionCue>,
    },
    /// Swaps one clip's media for another, keeping its timing and placement.
    ReplaceMedia {
        id: String,
        media_id: String,
    },
    /// Adds a library template's media and layers as new tracks starting at `start`.
    InsertTemplate {
        name: String,
        start: i64,
        assets: Vec<MediaAsset>,
        layers: Vec<super::TemplateTrack>,
    },
    /// Places transparent library media; an empty track ID uses a Stickers track.
    AddSticker {
        media_id: String,
        track_id: String,
        start: i64,
    },
    /// Places an effect layer: an original effect applied to everything below it.
    AddEffectLayer {
        effect: String,
        #[serde(default)]
        name: String,
        track_id: String,
        start: i64,
    },
    /// Adds a layered title; the clip lasts the template's natural length.
    AddTemplateTitle {
        track_id: String,
        start: i64,
        template: Box<super::TitleTemplate>,
    },
    Move {
        ids: Vec<String>,
        delta: i64,
        target_track: Option<String>,
    },
    Trim {
        id: String,
        edge: String,
        frame: i64,
    },
    Split {
        ids: Vec<String>,
        frame: i64,
    },
    /// Cut away the part of each clip before (`left`) or after (`right`) the playhead.
    TrimToPlayhead {
        ids: Vec<String>,
        edge: String,
        frame: i64,
        ripple: bool,
    },
    Delete {
        ids: Vec<String>,
        ripple: bool,
    },
    Properties {
        id: String,
        props: Properties,
    },
    StyleCaptionTrack {
        id: String,
    },
    /// Copies one static title's or caption's look (style, colour, size and
    /// formatting) to every title of the same kind on its track or in the project.
    ApplyTitleStyle {
        id: String,
        #[serde(default)]
        scope: TitleStyleScope,
    },
    /// Relabels every caption of one speaker on a caption track, and restyles
    /// them when a style is given (a recognised voice's caption style).
    SetCaptionSpeaker {
        track_id: String,
        from: String,
        speaker: super::CaptionSpeaker,
        #[serde(default)]
        style: Option<Box<super::StaticTitle>>,
    },
    /// Adds automatic volume changes (keyframed on top of each clip's volume)
    /// and turns Auto normalize off for the listed clips, all of which carry audio.
    LevelClipsAudio {
        levels: Vec<super::ClipLevel>,
    },
    SetTitle {
        id: String,
        title: Title,
    },
    /// Places a title's text at one of nine frame positions and clears the clip's position
    /// offset, so the chosen anchor lands where it says in the frame.
    AlignTitle {
        id: String,
        align: String,
        vertical_anchor: super::TitleVerticalAnchor,
    },
    SetTitleSlot {
        id: String,
        slot: String,
        text: String,
    },
    SetTransition {
        id: String,
        kind: String,
        frames: i64,
    },
    DetachAudio {
        id: String,
    },
    Relink {
        media_id: String,
        asset: MediaAsset,
    },
}

/// Where `Edit::ApplyTitleStyle` copies a title's look.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TitleStyleScope {
    /// Every matching title on the source clip's track.
    #[default]
    Track,
    /// Every matching title on unlocked tracks across the project.
    Project,
}
