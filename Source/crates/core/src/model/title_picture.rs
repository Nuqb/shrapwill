use super::{AnimationSettings, Keyframes, Properties, VideoSettings};
use serde::{Deserialize, Serialize};

/// The Video and Animation settings shared by reusable titles and text tracks.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TitlePicture {
    #[serde(default)]
    pub video: Box<VideoSettings>,
    pub scale: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_y: Option<f64>,
    #[serde(default)]
    pub anchor_x: f64,
    #[serde(default)]
    pub anchor_y: f64,
    #[serde(default)]
    pub corner_radius: f64,
    pub rotation: f64,
    pub opacity: f64,
    #[serde(default)]
    pub blend_mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyframes: Option<Box<Keyframes>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub animation: Option<Box<AnimationSettings>>,
    /// Source rate for preset durations stored in frames.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub animation_fps: Option<f64>,
}

impl TitlePicture {
    pub(super) fn at_rate(&mut self, fps: f64) {
        if let (Some(animation), Some(source)) = (&mut self.animation, self.animation_fps) {
            if source != fps {
                let convert = |frames| ((frames as f64 * fps / source).round() as i64).max(1);
                animation.frames = convert(animation.frames).min(36_000);
                animation.combo_frames = animation.combo_frames.map(convert);
                animation.keyframe_frames = animation.keyframe_frames.map(convert);
                self.animation_fps = Some(fps);
            }
        }
    }

    pub(super) fn apply(self, props: &mut Properties) {
        props.video = self.video;
        props.scale = self.scale;
        props.scale_y = self.scale_y;
        props.anchor_x = self.anchor_x;
        props.anchor_y = self.anchor_y;
        props.corner_radius = self.corner_radius;
        props.rotation = self.rotation;
        props.opacity = self.opacity;
        props.blend_mode = self.blend_mode;
        props.keyframes = self.keyframes;
        props.animation = self.animation;
    }

    pub(super) fn validate(&self) -> Result<(), String> {
        if self
            .animation_fps
            .is_some_and(|rate| !(1.0..=120.).contains(&rate))
        {
            return Err("Invalid title animation frame rate.".into());
        }
        let mut props = Properties::default();
        self.clone().apply(&mut props);
        super::validation::validate_properties(&props)
    }
}
