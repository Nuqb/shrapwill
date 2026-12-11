use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    sync::{Arc, OnceLock},
};

mod motion_pack;
pub(crate) use motion_pack::is_pack_id;
pub use motion_pack::{pack_motions, CursorAnimation, PackMotion};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AnimationSettings {
    pub keyframe: String,
    pub in_preset: String,
    pub out_preset: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub loop_preset: String,
    /// A clip motion replacing In and Out.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub combo_preset: String,
    /// Without an explicit duration these presets follow the clip length.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub combo_frames: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyframe_frames: Option<i64>,
    pub frames: i64,
}
impl Default for AnimationSettings {
    fn default() -> Self {
        Self {
            keyframe: String::new(),
            in_preset: String::new(),
            out_preset: String::new(),
            loop_preset: String::new(),
            combo_preset: String::new(),
            combo_frames: None,
            keyframe_frames: None,
            frames: 30,
        }
    }
}
impl AnimationSettings {
    /// Bundled presets must exist; optional content-pack motions only need a
    /// well-formed id, so a project still opens while its pack is unavailable.
    pub fn valid(&self) -> bool {
        self.frames > 0
            && self.frames <= 36000
            && self.combo_frames.is_none_or(|n| n > 0)
            && self.keyframe_frames.is_none_or(|n| n > 0)
            && [
                &self.keyframe,
                &self.in_preset,
                &self.out_preset,
                &self.loop_preset,
                &self.combo_preset,
            ]
            .iter()
            .all(|id| id.is_empty() || is_pack_id(id) || bundled_preset(id).is_some())
    }
}

/// One curve key on normalized time (0..1). Handles are absolute cubic Bezier
/// control points `[time, value]`; a segment with neither handle is linear.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CurveKey {
    pub time: f64,
    pub value: f64,
    /// Control point leaving this key toward the next one.
    pub out_handle: Option<[f64; 2]>,
    /// Control point arriving at this key from the previous one.
    pub in_handle: Option<[f64; 2]>,
}
impl CurveKey {
    pub fn linear(time: f64, value: f64) -> Self {
        Self {
            time,
            value,
            out_handle: None,
            in_handle: None,
        }
    }
}

/// A transform motion: Position_x/y, Scale_x/y, Rotation and Opacity curves.
#[derive(Debug, Clone, PartialEq)]
pub struct AnimationPreset {
    pub id: String,
    pub name: String,
    pub scene: String,
    /// Whether the motion is also offered for titles.
    pub titles: bool,
    pub curves: BTreeMap<String, Vec<CurveKey>>,
}

#[derive(Deserialize)]
struct BundledPreset {
    id: String,
    name: String,
    scene: String,
    curves: BTreeMap<String, Vec<[f64; 2]>>,
}

fn bundled_preset(id: &str) -> Option<&'static Arc<AnimationPreset>> {
    static CATALOG: OnceLock<Vec<Arc<AnimationPreset>>> = OnceLock::new();
    CATALOG
        .get_or_init(|| {
            let presets: Vec<BundledPreset> = serde_json::from_str(include_str!(
                "../../../../src/features/library/catalog/animation-presets.json"
            ))
            .expect("bundled animation catalog");
            presets
                .into_iter()
                .map(|p| {
                    let curves = p
                        .curves
                        .into_iter()
                        .map(|(key, points)| {
                            let keys = points.iter().map(|[t, v]| CurveKey::linear(*t, *v));
                            (key, keys.collect())
                        })
                        .collect();
                    Arc::new(AnimationPreset {
                        id: p.id,
                        name: p.name,
                        scene: p.scene,
                        titles: false,
                        curves,
                    })
                })
                .collect()
        })
        .iter()
        .find(|p| p.id == id)
}

/// Resolves a bundled preset or an installed content-pack motion.
pub(crate) fn animation_preset(id: &str) -> Option<Arc<AnimationPreset>> {
    if id.is_empty() {
        return None;
    }
    if is_pack_id(id) {
        return motion_pack::pack_motion(id);
    }
    bundled_preset(id).cloned()
}
