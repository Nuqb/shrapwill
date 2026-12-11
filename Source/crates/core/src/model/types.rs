use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub fn id() -> String {
    Uuid::new_v4().to_string()
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FrameRate {
    pub num: u32,
    pub den: u32,
}
impl Default for FrameRate {
    fn default() -> Self {
        Self { num: 30, den: 1 }
    }
}
impl FrameRate {
    pub fn fps(&self) -> f64 {
        self.num as f64 / self.den as f64
    }
    pub fn seconds(&self, frames: i64) -> f64 {
        frames as f64 * self.den as f64 / self.num as f64
    }
    pub fn frames(&self, seconds: f64) -> i64 {
        (seconds * self.fps()).round() as i64
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaAsset {
    pub id: String,
    pub path: String,
    pub name: String,
    pub kind: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
    pub preview_path: Option<String>,
    pub thumbnail_path: Option<String>,
    #[serde(default)]
    pub waveform: std::sync::Arc<[f32]>,
    #[serde(default)]
    pub missing: bool,
    /// Transparent media: the codec whose alpha layer needs an explicit decoder
    /// (`vp8`/`vp9`), or `image` for transparent stills. Absent for opaque media.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_codec: Option<String>,
    /// Timeline artwork derived from the media; absent until it is prepared.
    #[serde(default)]
    pub analysis: MediaAnalysis,
}
/// Bumped when timeline artwork changes so older projects regenerate it.
pub const MEDIA_ANALYSIS_VERSION: u32 = 3;
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MediaAnalysis {
    /// `MEDIA_ANALYSIS_VERSION` that produced the artwork; 0 means never prepared.
    pub version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filmstrip: Option<Filmstrip>,
}
/// Evenly spaced frames tiled left to right, `chunk_frames` per image.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Filmstrip {
    /// One image per chunk; empty while that chunk is still being prepared.
    pub chunks: Vec<String>,
    pub frames: u32,
    pub chunk_frames: u32,
    pub tile_width: u32,
    pub tile_height: u32,
}
#[derive(Clone, Copy, Default, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EffectDirection {
    #[default]
    Original,
    Opposite,
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Properties {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub puppet: Option<Box<super::PuppetRig>>,
    pub video: Box<VideoSettings>,
    pub animation: Option<Box<super::AnimationSettings>>,
    pub speed: Option<Box<SpeedSettings>>,
    pub audio: Box<super::AudioSettings>,
    pub grade: Box<super::ColorGrade>,
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_y: Option<f64>,
    pub anchor_x: f64,
    pub anchor_y: f64,
    pub corner_radius: f64,
    pub rotation: f64,
    pub opacity: f64,
    /// Layer blend mode (`model::blend`); empty means Normal.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub blend_mode: String,
    /// Keyframed picture properties; keyed properties ignore their static values.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyframes: Option<Box<super::Keyframes>>,
    /// Shape mask relative to the picture (the Mask panel).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_mask: Option<Box<super::ShapeMask>>,
    pub crop_left: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crop_preset: Option<String>,
    pub crop_right: f64,
    pub crop_top: f64,
    pub crop_bottom: f64,
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub warmth: f64,
    pub tint: f64,
    pub sepia: f64,
    pub invert: f64,
    pub posterize: f64,
    pub mosaic: f64,
    pub rgb_split: f64,
    pub shake: f64,
    pub mirror: f64,
    pub wave: f64,
    pub vignette: f64,
    pub scanlines: f64,
    pub effect_style: u32,
    pub effect_amount: f64,
    #[serde(deserialize_with = "crate::transition_sources::saved_kind")]
    pub original_effect: String,
    #[serde(deserialize_with = "crate::transition_sources::saved_kind")]
    pub original_filter: String,
    pub filter_strength: f64,
    pub effect_strength: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effect_range: Option<[i64; 2]>,
    #[serde(default)]
    pub transparent_effect_edges: bool,
    pub effect_loop: bool,
    pub effect_direction: EffectDirection,
    pub effect_disabled: bool,
    pub effect_speed: Option<f64>,
    pub effect_power: Option<f64>,
    pub effect_gradual: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effect_knobs: Vec<Option<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letterbox_curves: Option<Box<LetterboxCurves>>,
    pub effect_rgb: bool,
    pub effect_blur: bool,
    pub effect_mask: Option<EffectMask>,
    pub gain_db: f64,
    pub fade_in: i64,
    pub fade_out: i64,
    /// Frame-anchored mask, such as a split-screen cell. Absent for ordinary clips.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mask: Option<Box<super::ClipMask>>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EffectMask {
    pub shape: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub invert: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct LetterboxCurves {
    #[serde(rename = "in", skip_serializing_if = "Option::is_none")]
    pub entrance: Option<SlideCurve>,
    #[serde(rename = "out", skip_serializing_if = "Option::is_none")]
    pub exit: Option<SlideCurve>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SlideCurve {
    #[serde(default)]
    pub ease: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub curve: Option<[f64; 4]>,
}

impl Properties {
    pub fn has_effect_keys(&self) -> bool {
        self.keyframes
            .as_ref()
            .is_some_and(|keys| !keys.effect_strength.is_empty())
    }
    pub fn effect_active(&self, frame: i64) -> bool {
        !self.effect_disabled
            && self
                .effect_range
                .is_none_or(|[start, end]| (start..end).contains(&frame))
    }
}

impl Default for Properties {
    fn default() -> Self {
        Self {
            video: Box::default(),
            animation: None,
            puppet: None,
            speed: None,
            audio: Box::default(),
            grade: Box::default(),
            x: 0.,
            y: 0.,
            scale: 1.,
            scale_y: None,
            anchor_x: 0.,
            anchor_y: 0.,
            corner_radius: 0.,
            rotation: 0.,
            opacity: 1.,
            blend_mode: String::new(),
            keyframes: None,
            shape_mask: None,
            crop_left: 0.,
            crop_preset: None,
            crop_right: 0.,
            crop_top: 0.,
            crop_bottom: 0.,
            brightness: 0.,
            contrast: 1.,
            saturation: 1.,
            warmth: 0.,
            tint: 0.,
            sepia: 0.,
            invert: 0.,
            posterize: 0.,
            mosaic: 0.,
            rgb_split: 0.,
            shake: 0.,
            mirror: 0.,
            wave: 0.,
            vignette: 0.,
            scanlines: 0.,
            effect_style: 0,
            effect_amount: 0.,
            original_effect: String::new(),
            original_filter: String::new(),
            filter_strength: 1.,
            effect_strength: 1.,
            effect_range: None,
            transparent_effect_edges: false,
            effect_loop: false,
            effect_direction: EffectDirection::Original,
            effect_disabled: false,
            effect_speed: None,
            effect_power: None,
            effect_gradual: None,
            effect_knobs: vec![],
            letterbox_curves: None,
            effect_rgb: false,
            effect_blur: false,
            effect_mask: None,
            gain_db: 0.,
            fade_in: 0,
            fade_out: 0,
            mask: None,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Title {
    pub text: String,
    #[serde(deserialize_with = "super::title_styles::saved_style")]
    pub style: String,
    pub font_size: f64,
    pub color: String,
    pub image_path: Option<String>,
    /// Layered animated design; absent for static titles and older projects.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<Box<super::TitleTemplate>>,
    /// Formatting layered over a static title's style; absent when untouched.
    #[serde(default, skip_serializing_if = "super::TitleFormat::is_default")]
    pub format: super::TitleFormat,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<super::CaptionSpeaker>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub kind: String,
    pub frames: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub media_id: Option<String>,
    pub name: String,
    pub start: i64,
    pub duration: i64,
    pub source_in: f64,
    pub link: Option<String>,
    pub audio_enabled: bool,
    pub props: Properties,
    pub title: Option<Title>,
    pub transition: Option<Transition>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_default: Option<Box<super::StaticTitle>>,
    pub id: String,
    pub name: String,
    pub kind: String,
    pub locked: bool,
    pub muted: bool,
    pub visible: bool,
    pub clips: Vec<Clip>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub version: u32,
    #[serde(default)]
    pub magnetic_timeline: bool,
    #[serde(default)]
    pub auto_ripple: bool,
    /// Clips on other tracks follow the main-track clip they sit over.
    #[serde(default)]
    pub connected_clips: bool,
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub fps: FrameRate,
    pub assets: Vec<MediaAsset>,
    pub tracks: Vec<Track>,
}
impl Track {
    pub fn is_text_track(&self) -> bool {
        self.kind == "text"
            || self.kind == "video"
                && (self.text_default.is_some()
                    || !self.clips.is_empty() && self.clips.iter().all(|clip| clip.title.is_some()))
    }
}

impl Default for Project {
    fn default() -> Self {
        Self {
            version: 1,
            magnetic_timeline: false,
            auto_ripple: false,
            connected_clips: false,
            id: id(),
            name: "Untitled project".into(),
            width: 1920,
            height: 1080,
            fps: FrameRate::default(),
            assets: vec![],
            tracks: vec![
                Track {
                    text_default: None,
                    id: id(),
                    name: "Video 1".into(),
                    kind: "video".into(),
                    locked: false,
                    muted: false,
                    visible: true,
                    clips: vec![],
                },
                Track {
                    text_default: None,
                    id: id(),
                    name: "Audio 1".into(),
                    kind: "audio".into(),
                    locked: false,
                    muted: false,
                    visible: true,
                    clips: vec![],
                },
            ],
        }
    }
}
impl Project {
    pub fn duration(&self) -> i64 {
        self.tracks
            .iter()
            .flat_map(|t| &t.clips)
            .map(|c| c.start + c.duration)
            .max()
            .unwrap_or(0)
    }
    pub fn clip(&self, clip_id: &str) -> Option<(&Track, &Clip)> {
        self.tracks
            .iter()
            .find_map(|t| t.clips.iter().find(|c| c.id == clip_id).map(|c| (t, c)))
    }
    pub fn validate(&self) -> Result<(), String> {
        super::validation::validate(self)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeedSettings {
    pub media_id: String,
    pub source_in: f64,
    pub duration: i64,
    pub rendered_duration: i64,
    pub rate: f64,
    pub reverse: bool,
    pub maintain_pitch: bool,
    pub points: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct VideoSettings {
    pub footage_blur_enabled: bool,
    pub blur_range: u8,
    pub blur_intensity: u8,
    pub blur_direction: String,
    pub shutter_phase: Option<f64>,
    pub shutter_samples: Option<u8>,
    pub transform_enabled: bool,
    pub compositing_enabled: bool,
    pub flip_horizontal: bool,
    pub flip_vertical: bool,
    pub height_scale: f64,
    pub path_curve: bool,
    pub motion_blur_enabled: bool,
    pub motion_blur: f64,
}
impl Default for VideoSettings {
    fn default() -> Self {
        Self {
            footage_blur_enabled: false,
            blur_range: 40,
            blur_intensity: 50,
            blur_direction: "centered".into(),
            shutter_phase: None,
            shutter_samples: None,
            transform_enabled: true,
            compositing_enabled: true,
            flip_horizontal: false,
            flip_vertical: false,
            height_scale: 1.,
            path_curve: false,
            motion_blur_enabled: false,
            motion_blur: 0.5,
        }
    }
}
