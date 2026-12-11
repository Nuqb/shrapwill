//! Transform motions from the optional content pack (`manifests/motions.json`).
//!
//! Entries keep the source keyframes: per property a list of
//! `{time, value, interpolation, leftDerivative, rightDerivative,
//! leftDerivativeY, rightDerivativeY}` with times in seconds. A key whose
//! `interpolation` has bit 4 leaves on a cubic Bezier; bit 8 arrives on one.
//! For the segment from key A to key B (`dt = B.time - A.time`):
//! - the leaving handle sits at `A.time + rightDerivative * dt` with value
//!   `A.value + rightDerivativeY * (handle time - A.time)`;
//! - the arriving handle sits at `A.time + leftDerivative * dt` (a fraction of
//!   the same segment, measured from its start) with value
//!   `B.value - leftDerivativeY * (B.time - handle time)`;
//! - a side without its bit uses the key itself as the control point, and a
//!   segment with neither bit is linear.
//!
//! Times are normalized by the entry's `duration` (or its last key time).
use super::{AnimationPreset, CurveKey};
use crate::content_pack::{self, ContentPack};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
};

/// Content-pack motion ids start with this prefix; bundled ids never do.
pub(crate) const MOTION_ID_PREFIX: &str = "motion:";
const MAX_ID_LENGTH: usize = 160;
const MAX_KEYS: usize = 1024;
const BEZIER_OUT: u64 = 4;
const BEZIER_IN: u64 = 8;
const PROPERTIES: [&str; 6] = [
    "Position_x",
    "Position_y",
    "Scale_x",
    "Scale_y",
    "Rotation",
    "Opacity",
];

/// One manifest entry: a usable preset, or a visible entry with a reason.
#[derive(Debug, Clone)]
pub struct PackMotion {
    pub id: String,
    pub name: String,
    pub scene: String,
    pub category: String,
    pub titles: bool,
    pub animator: Option<String>,
    pub cursor: Option<Arc<CursorAnimation>>,
    pub shader_kind: Option<String>,
    pub preset: Option<Arc<AnimationPreset>>,
    pub unavailable: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorAnimation {
    pub frames: Vec<String>,
    pub aspect: f64,
    pub scale: f64,
    pub offset: f64,
    pub reverse: bool,
    pub linear: bool,
    pub per_char: bool,
    pub loop_media: bool,
    pub outgoing: bool,
}
impl CursorAnimation {
    fn valid(&self) -> bool {
        (1..=512).contains(&self.frames.len())
            && self
                .frames
                .iter()
                .all(|hash| content_pack::normalize_hash(hash).is_some())
            && self.aspect > 0.
            && self.aspect <= 100.
            && (0. ..=10.).contains(&self.scale)
            && self.offset.abs() <= 4.
    }
}

pub(crate) fn is_pack_id(id: &str) -> bool {
    id.len() <= MAX_ID_LENGTH
        && id.strip_prefix(MOTION_ID_PREFIX).is_some_and(|rest| {
            !rest.is_empty()
                && rest
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.:-".contains(&b))
        })
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RawKey {
    time: f64,
    value: f64,
    #[serde(default)]
    interpolation: u64,
    left_derivative: Option<f64>,
    right_derivative: Option<f64>,
    left_derivative_y: Option<f64>,
    right_derivative_y: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEntry {
    id: String,
    name: String,
    scene: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    titles: bool,
    animator: Option<String>,
    cursor: Option<CursorAnimation>,
    shader_kind: Option<String>,
    #[serde(default)]
    duration: f64,
    #[serde(default)]
    curves: BTreeMap<String, Vec<RawKey>>,
    unavailable: Option<String>,
}

fn segment_handles(a: &RawKey, b: &RawKey, end: f64) -> (Option<[f64; 2]>, Option<[f64; 2]>) {
    let dt = b.time - a.time;
    let leaves = a.interpolation & BEZIER_OUT != 0;
    let arrives = b.interpolation & BEZIER_IN != 0;
    if !(leaves || arrives) {
        return (None, None);
    }
    let out = if leaves {
        let time = a.time + a.right_derivative.unwrap_or(1. / 3.).clamp(0., 1.) * dt;
        [
            time,
            a.value + a.right_derivative_y.unwrap_or(0.) * (time - a.time),
        ]
    } else {
        [a.time, a.value]
    };
    let incoming = if arrives {
        let time = a.time + b.left_derivative.unwrap_or(2. / 3.).clamp(0., 1.) * dt;
        [
            time,
            b.value - b.left_derivative_y.unwrap_or(0.) * (b.time - time),
        ]
    } else {
        [b.time, b.value]
    };
    let normalize = |[t, v]: [f64; 2]| [t / end, v];
    (Some(normalize(out)), Some(normalize(incoming)))
}

/// Converts source keys (seconds) to normalized Bezier curve keys.
pub(crate) fn convert_curve(raw: &[RawKey], end: f64) -> Option<Vec<CurveKey>> {
    let mut keys: Vec<&RawKey> = Vec::with_capacity(raw.len());
    for key in raw {
        let finite = [key.time, key.value].iter().all(|v| v.is_finite());
        if !finite || key.time < 0. {
            return None;
        }
        match keys.last() {
            Some(last) if key.time < last.time => return None,
            Some(last) if key.time == last.time => *keys.last_mut()? = key,
            _ => keys.push(key),
        }
    }
    let mut curve: Vec<CurveKey> = keys
        .iter()
        .map(|k| CurveKey::linear(k.time / end, k.value))
        .collect();
    for i in 1..keys.len() {
        let (out, incoming) = segment_handles(keys[i - 1], keys[i], end);
        curve[i - 1].out_handle = out;
        curve[i].in_handle = incoming;
    }
    let handles_finite = curve
        .iter()
        .flat_map(|k| [k.out_handle, k.in_handle])
        .flatten()
        .all(|[t, v]| t.is_finite() && v.is_finite());
    match curve.len() {
        0 => None,
        1 => Some(vec![curve[0], CurveKey::linear(1., curve[0].value)]),
        _ if handles_finite => Some(curve),
        _ => None,
    }
}

fn convert_preset(entry: &RawEntry) -> Result<AnimationPreset, String> {
    let last = entry
        .curves
        .values()
        .flatten()
        .map(|k| k.time)
        .fold(0., f64::max);
    let end = if entry.duration > 0. {
        entry.duration
    } else {
        last
    };
    if !end.is_finite() || end <= 0. {
        return Err("The motion has no duration.".into());
    }
    let mut curves = BTreeMap::new();
    for (name, keys) in &entry.curves {
        if !PROPERTIES.contains(&name.as_str()) || keys.len() > MAX_KEYS {
            return Err(format!("The motion uses an unsupported property {name}."));
        }
        let curve = convert_curve(keys, end).ok_or("The motion has invalid keyframes.")?;
        curves.insert(name.clone(), curve);
    }
    if curves.is_empty() {
        return Err("The motion has no transform keyframes.".into());
    }
    Ok(AnimationPreset {
        id: entry.id.clone(),
        name: entry.name.clone(),
        scene: entry.scene.clone(),
        titles: entry.titles,
        curves,
    })
}

/// Parses one manifest entry; malformed entries return `None` and are skipped.
pub(crate) fn parse_entry(value: &Value) -> Option<PackMotion> {
    let entry: RawEntry = serde_json::from_value(value.clone()).ok()?;
    let scenes = [
        "animation_scene_in",
        "animation_scene_out",
        "animation_scene_loop",
        "animation_scene_combo",
        "keyframe",
    ];
    if !is_pack_id(&entry.id) || !scenes.contains(&entry.scene.as_str()) {
        return None;
    }
    let animator = entry.animator.clone().filter(|id| {
        entry.titles
            && if id.starts_with("cursor:") {
                id.strip_prefix("cursor:") == Some(&entry.id)
                    && entry.cursor.as_ref().is_some_and(CursorAnimation::valid)
            } else {
                crate::render::title_template::is_supported(id)
            }
    });
    // Title motions run title-animation programs; clip motions run clip-motion programs.
    let family = if entry.titles {
        "title-animation"
    } else {
        "motion"
    };
    let shader_kind = entry.shader_kind.clone().filter(|kind| {
        crate::transition_sources::source(kind)
            .is_some_and(|s| s.family == family && crate::transition_sources::runnable(&s))
    });
    let (preset, unavailable) = match (&entry.unavailable, convert_preset(&entry)) {
        (Some(reason), _) => (None, Some(reason.clone())),
        (None, Ok(preset)) => (Some(Arc::new(preset)), None),
        (None, Err(_)) if animator.is_some() || shader_kind.is_some() => (None, None),
        (None, Err(reason)) => (None, Some(reason)),
    };
    Some(PackMotion {
        id: entry.id,
        name: entry.name,
        scene: entry.scene,
        category: entry.category,
        titles: entry.titles,
        preset,
        animator,
        cursor: entry.cursor.map(Arc::new),
        shader_kind,
        unavailable,
    })
}

fn load(pack: &ContentPack) -> Vec<PackMotion> {
    let Some(manifest) = pack.manifest("motions") else {
        return Vec::new();
    };
    let entries = manifest["entries"].as_array().cloned().unwrap_or_default();
    entries.iter().filter_map(parse_entry).collect()
}

struct Cache {
    pack: Arc<ContentPack>,
    motions: Arc<Vec<PackMotion>>,
}

/// Motions of the active pack, read once per installed pack.
pub fn pack_motions() -> Arc<Vec<PackMotion>> {
    static CACHE: Mutex<Option<Cache>> = Mutex::new(None);
    let Some(pack) = content_pack::active() else {
        return Arc::default();
    };
    let Ok(mut cache) = CACHE.lock() else {
        return Arc::new(load(&pack));
    };
    if let Some(current) = cache.as_ref().filter(|c| Arc::ptr_eq(&c.pack, &pack)) {
        return current.motions.clone();
    }
    let motions = Arc::new(load(&pack));
    *cache = Some(Cache {
        pack,
        motions: motions.clone(),
    });
    motions
}

pub(crate) fn pack_motion(id: &str) -> Option<Arc<AnimationPreset>> {
    pack_motions()
        .iter()
        .find(|m| m.id == id)
        .and_then(|m| m.preset.clone())
}

#[cfg(test)]
mod tests;
