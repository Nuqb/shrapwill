//! Shared render planning, title rasterization, layered title frames, color, and original-media export.
mod animation;
use crate::{
    media::{self, Cancel, ExportSettings},
    model::id,
    Clip, Project,
};
#[cfg(test)]
pub(crate) use animation::curve_value as test_curve_value;
pub use animation::{pack_motion_catalog, MotionListing};
use serde::Serialize;
use std::{fs, path::Path, sync::atomic::Ordering};

mod analysis;
mod audio;
mod caption_audio;
mod caption_layout;
pub use caption_audio::{AudioWindow, CaptionAudio};
mod blend;
mod clip_mask;
mod color;
mod grading;
pub use analysis::{analyze_frame, AnalysisFrame};
mod creative_effects;
mod demo;
mod demo_photos;
mod effect_motion;
mod encoding;
mod export;
mod expression;
pub mod footage_blur;
mod gpu_process;
mod interval;
mod letterbox;
mod lettering;
mod motion_geometry;
mod motion_transitions;
mod original_resources;
mod picture_motion;
mod picture_transform;
mod plan;
mod ported;
mod ported_export;
mod puppet;
mod segments;
mod source_effects;
mod spatial;
mod title_bounds;
mod title_effect_timing;
mod title_fill_svg;
mod title_format_svg;
mod title_perspective;
mod title_svg;
pub mod title_template;
mod titles;
mod transitions;
mod video;
pub use color::{color_lut, transition_opacity, write_lut};
pub use demo::{preset_demo, DemoOptions};
pub use export::{export, export_frames, ExportOutput};
pub use plan::{plan, render_clip, RenderClip, RenderPlan};
pub use titles::{prepare_titles, prepare_titles_with};
#[cfg(test)]
mod budget_tests;
#[cfg(test)]
mod demo_tests;
#[cfg(test)]
mod tests;
