//! Versioned project model, undoable editing, and local project storage.
pub mod agent;
mod animation;
pub(crate) use animation::animation_preset;
pub use animation::{
    pack_motions, AnimationPreset, AnimationSettings, CursorAnimation, CurveKey, PackMotion,
};
mod audio;
pub mod blend;
pub mod keyframes;
pub mod shape_mask;
pub use audio::{AudioSettings, ClipLevel};
pub use blend::BLEND_MODES;
pub use keyframes::{Keyframes, PropertyKeyframe};
pub use shape_mask::ShapeMask;
mod clip_mask;
pub use clip_mask::{ClipMask, MaskKey, MaskShape};
mod clipboard;
mod connected;
mod edit;
mod editor;
mod grading;
mod magnetic;
pub mod merge;
mod mutations;
mod picture_settings;
mod puppet;
pub use puppet::{PinCycle, PinKey, PuppetMotion, PuppetPin, PuppetRig};
mod project_format;
mod selection;
mod storage;
mod templates;
mod timeline_rules;
pub use templates::{
    TemplateAnimation, TemplateClip, TemplateSpeed, TemplateTrack, TemplateTransition, TEXT_SLOT,
};
mod title_fill;
mod title_format;
pub use title_fill::{GradientStop as TitleFillStop, TitleFill};
pub use title_format::{
    TitleBackground, TitleFormat, TitleGlow, TitleOutline, TitlePath, TitlePathKind,
    TitlePerspective, TitleShadow, TitleVerticalAnchor, TEXT_ALIGNMENTS, TEXT_CASES,
};
mod title_picture;
mod title_styles;
pub use title_picture::TitlePicture;
mod title_template;
mod types;
mod validation;
pub use grading::ColorGrade;

pub use edit::{Edit, TitleStyleScope};
pub use editor::Editor;
use magnetic::{close_main_gaps, insert_main_clips, main_timing};
use selection::{ensure_unlocked, find_mut, linked_ids};
use std::{fs, path::Path};
pub use storage::{atomic_write, replace_file};
pub use title_template::*;
pub use types::*;

mod captions;
#[cfg(test)]
mod tests;
pub use captions::{subtitle_text, CaptionCue, CaptionSpeaker, ExistingCaptions, StaticTitle};
pub use mutations::{caption_conflicts, CaptionPlacement};
