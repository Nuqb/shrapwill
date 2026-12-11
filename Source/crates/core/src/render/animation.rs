//! Fixed-canvas inverse transforms keep animation memory bounded at output resolution.
//!
//! Linear curves keep their original piecewise-linear expression. Bezier curves are
//! sampled adaptively into piecewise-linear points (within [`SAMPLE_TOLERANCE`] of the
//! curve's value range) and evaluated through a balanced comparison tree, so the
//! per-pixel cost grows with the logarithm of the point count.
use crate::{
    model::{animation_preset, keyframes::easing, pack_motions, CurveKey},
    Clip,
};
use serde::Serialize;
use std::collections::BTreeMap;

/// Largest allowed gap between a Bezier curve and its linear samples, as a
/// fraction of the curve's value range.
const SAMPLE_TOLERANCE: f64 = 0.002;
const MAX_SUBDIVISION_DEPTH: u32 = 10;

fn is_linear(keys: &[CurveKey]) -> bool {
    keys.iter()
        .all(|k| k.out_handle.is_none() && k.in_handle.is_none())
}
fn cubic([a, b, c, d]: [f64; 4], s: f64) -> f64 {
    let r = 1. - s;
    r * r * r * a + 3. * r * r * s * b + 3. * r * s * s * c + s * s * s * d
}
/// One cubic segment between two keys; handle times are clamped to the segment
/// so time is monotonic in the curve parameter.
struct Segment {
    times: [f64; 4],
    values: [f64; 4],
    /// Largest allowed gap between the curve and its linear samples.
    tolerance: f64,
}
impl Segment {
    fn new(a: &CurveKey, b: &CurveKey, tolerance: f64) -> Self {
        let p1 = a.out_handle.unwrap_or([a.time, a.value]);
        let p2 = b.in_handle.unwrap_or([b.time, b.value]);
        Self {
            times: [
                a.time,
                p1[0].clamp(a.time, b.time),
                p2[0].clamp(a.time, b.time),
                b.time,
            ],
            values: [a.value, p1[1], p2[1], b.value],
            tolerance,
        }
    }
    fn value(&self, t: f64) -> f64 {
        if self.times[3] <= self.times[0] {
            return self.values[3];
        }
        let (mut low, mut high) = (0., 1.);
        for _ in 0..60 {
            let mid = (low + high) / 2.;
            if cubic(self.times, mid) < t {
                low = mid;
            } else {
                high = mid;
            }
        }
        cubic(self.values, (low + high) / 2.)
    }
    /// Appends linear points from `span.0` (exclusive) to `span.1` within the tolerance.
    fn subdivide(&self, span: (f64, f64), depth: u32, out: &mut Vec<[f64; 2]>) {
        let (t0, t1) = span;
        let (v0, v1) = (self.value(t0), self.value(t1));
        let worst = [0.25, 0.5, 0.75]
            .iter()
            .map(|f| (self.value(t0 + (t1 - t0) * f) - (v0 + (v1 - v0) * f)).abs())
            .fold(0., f64::max);
        if worst > self.tolerance && depth < MAX_SUBDIVISION_DEPTH {
            let mid = (t0 + t1) / 2.;
            self.subdivide((t0, mid), depth + 1, out);
            self.subdivide((mid, t1), depth + 1, out);
        } else {
            out.push([t1, v1]);
        }
    }
}
/// Exact curve value at normalized time `t` (clamped to the first/last key).
#[cfg(test)]
pub(crate) fn curve_value(keys: &[CurveKey], t: f64) -> f64 {
    let (Some(first), Some(last)) = (keys.first(), keys.last()) else {
        return 0.;
    };
    if t <= first.time {
        return first.value;
    }
    if t >= last.time {
        return last.value;
    }
    let index = keys.windows(2).position(|w| t <= w[1].time).unwrap_or(0);
    Segment::new(&keys[index], &keys[index + 1], 0.).value(t)
}
fn value_range(keys: &[CurveKey]) -> f64 {
    let values = keys.iter().flat_map(|k| {
        [
            Some(k.value),
            k.out_handle.map(|h| h[1]),
            k.in_handle.map(|h| h[1]),
        ]
    });
    let (min, max) = values
        .flatten()
        .fold((f64::MAX, f64::MIN), |(lo, hi), v| (lo.min(v), hi.max(v)));
    max - min
}
/// Piecewise-linear points for a curve; linear keys are returned unchanged.
pub(crate) fn sample(keys: &[CurveKey]) -> Vec<[f64; 2]> {
    let mut points: Vec<[f64; 2]> = keys
        .first()
        .map(|k| vec![[k.time, k.value]])
        .unwrap_or_default();
    let tolerance = (value_range(keys) * SAMPLE_TOLERANCE).max(1e-9);
    for pair in keys.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        if a.out_handle.is_none() && b.in_handle.is_none() {
            points.push([b.time, b.value]);
        } else {
            Segment::new(a, b, tolerance).subdivide((a.time, b.time), 0, &mut points);
        }
    }
    points
}
fn segment(left: [f64; 2], right: [f64; 2], t: &str) -> String {
    let span = (right[0] - left[0]).max(1e-9);
    format!(
        "{}+({})*clip((({t})-{})/{span},0,1)",
        left[1],
        right[1] - left[1],
        left[0]
    )
}
/// Balanced comparison tree over sampled points.
fn tree(points: &[[f64; 2]], t: &str) -> String {
    if points.len() <= 2 {
        let last = points[points.len() - 1];
        return segment(points[0], last, t);
    }
    let mid = points.len() / 2;
    format!(
        "if(lte(({t}),{}),{},{})",
        points[mid][0],
        tree(&points[..=mid], t),
        tree(&points[mid..], t)
    )
}
fn curve(keys: &[CurveKey], t: &str) -> String {
    if is_linear(keys) {
        let points: Vec<[f64; 2]> = keys.iter().map(|k| [k.time, k.value]).collect();
        return linear_curve(&points, t);
    }
    let points = sample(keys);
    if points.iter().all(|p| p[1] == points[0][1]) {
        return points[0][1].to_string();
    }
    tree(&points, t)
}
fn linear_curve(points: &[[f64; 2]], t: &str) -> String {
    if points.iter().all(|p| p[1] == points[0][1]) {
        return points[0][1].to_string();
    }
    let mut expression = String::new();
    for pair in points.windows(2).rev() {
        let [left, right] = [pair[0], pair[1]];
        let span = (right[0] - left[0]).max(1e-9);
        let value = format!(
            "{}+({})*clip((({t})-{})/{span},0,1)",
            left[1],
            right[1] - left[1],
            left[0]
        );
        expression = if expression.is_empty() {
            value
        } else {
            format!("if(lte(({t}),{}),{value},{expression})", right[0])
        };
    }
    expression
}
/// Straight pieces per key pair for curves export cannot write as one formula.
/// Bounces and springs turn several times, so they get the most pieces.
const CURVE_PIECES: usize = 48;
/// Frame/value points along a preset or drawn curve between two keys at frames `from`..`to`.
fn curve_points(
    a: &crate::PropertyKeyframe,
    b: &crate::PropertyKeyframe,
    from: f64,
    to: f64,
) -> Vec<[f64; 2]> {
    (0..=CURVE_PIECES)
        .map(|n| {
            let u = n as f64 / CURVE_PIECES as f64;
            [
                from + (to - from) * u,
                a.value + (b.value - a.value) * easing::progress(&a.ease, a.curve, u),
            ]
        })
        .collect()
}
/// FFmpeg expression for keyed values at clip-local frame `t` (see `model::keyframes`).
pub(super) fn keyed(keys: &[crate::PropertyKeyframe], fps: f64, t: &str) -> Option<String> {
    let first = keys.first()?;
    // Keys that never change the value need no per-frame (or per-pixel) arithmetic.
    if keys.iter().all(|key| key.value == first.value) {
        return Some(first.value.to_string());
    }
    let mut pieces = vec![(first.at * fps, first.value.to_string())];
    pieces.extend(
        keys.windows(2)
            .map(|pair| key_piece(&pair[0], &pair[1], fps, t)),
    );
    Some(choose(&pieces, &keys.last()?.value.to_string(), t))
}
/// The frame a key pair ends at, and its value at frame `t` before then.
fn key_piece(
    a: &crate::PropertyKeyframe,
    b: &crate::PropertyKeyframe,
    fps: f64,
    t: &str,
) -> (f64, String) {
    let (from, to) = (a.at * fps, b.at * fps);
    // Equal neighbours and holds keep the first value whatever the curve.
    let value = if a.value == b.value || a.ease == "hold" {
        a.value.to_string()
    } else if easing::is_exact(&a.ease) {
        let u = format!("clip((({t})-{from})/{},0,1)", (to - from).max(1e-9));
        let progress = match a.ease.as_str() {
            "ease" => format!("({u})*({u})*(3-2*({u}))"),
            _ => u,
        };
        format!("{}+({})*{progress}", a.value, b.value - a.value)
    } else {
        tree(&curve_points(a, b, from, to), t)
    };
    (to, value)
}
/// The first piece ending at or after `t`, or `last` beyond them all. Comparisons are
/// balanced, so a clip with thousands of keys does not nest thousands of levels deep.
fn choose(pieces: &[(f64, String)], last: &str, t: &str) -> String {
    match pieces {
        [] => last.to_string(),
        [(end, value)] => format!("if(lte(({t}),{end}),{value},{last})"),
        _ => {
            let (left, right) = pieces.split_at(pieces.len() / 2);
            let (end, value) = &left[left.len() - 1];
            format!(
                "if(lte(({t}),{end}),{},{})",
                choose(&left[..left.len() - 1], value, t),
                choose(right, last, t)
            )
        }
    }
}
pub(super) fn keyed_or(c: &Clip, property: &str, fps: f64, t: &str, fallback: f64) -> String {
    c.props
        .keyframes
        .as_ref()
        .and_then(|k| keyed(k.get(property), fps, t))
        .unwrap_or_else(|| fallback.to_string())
}
/// A content-pack motion as the interface uses it: sampled points on
/// normalized time, or the reason it is unavailable.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MotionListing {
    pub id: String,
    pub name: String,
    pub scene: String,
    pub category: String,
    pub titles: bool,
    pub animator: Option<String>,
    pub shader_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unavailable: Option<String>,
    pub curves: BTreeMap<String, Vec<[f64; 2]>>,
}
/// Lists the active pack's motions with curves sampled exactly as export renders them.
pub fn pack_motion_catalog() -> Vec<MotionListing> {
    pack_motions()
        .iter()
        .map(|m| MotionListing {
            id: m.id.clone(),
            name: m.name.clone(),
            scene: m.scene.clone(),
            category: m.category.clone(),
            titles: m.titles,
            animator: m.animator.clone(),
            shader_kind: m.shader_kind.clone(),
            unavailable: m.unavailable.clone(),
            curves: m
                .preset
                .iter()
                .flat_map(|p| p.curves.iter())
                .map(|(key, keys)| (key.clone(), sample(keys)))
                .collect(),
        })
        .collect()
}
/// The value of a property that leaves the clip unchanged.
fn identity(key: &str) -> f64 {
    if key.starts_with("Scale") || key == "Opacity" {
        100.
    } else if key.starts_with("Position") {
        0.5
    } else {
        0.
    }
}
pub(super) fn property(c: &Clip, key: &str, elapsed: &str) -> String {
    let scale = key.starts_with("Scale") || key == "Opacity";
    let Some(a) = c.props.animation.as_ref() else {
        return if scale { "1".into() } else { "0".into() };
    };
    let duration = (a.frames as f64).min(c.duration as f64 / 2.).max(0.5);
    let specs = [
        (
            &a.loop_preset,
            format!("mod(({elapsed}),{})/{}", a.frames, a.frames),
        ),
        (
            &a.keyframe,
            format!(
                "({elapsed})/{}",
                a.keyframe_frames.unwrap_or(c.duration).min(c.duration)
            ),
        ),
        (
            &a.combo_preset,
            format!(
                "({elapsed})/{}",
                a.combo_frames.unwrap_or(c.duration).min(c.duration)
            ),
        ),
        (&a.in_preset, format!("({elapsed})/{duration}")),
        (
            &a.out_preset,
            format!("(({elapsed})-{}+{duration})/{duration}", c.duration),
        ),
    ];
    let mut values = Vec::new();
    for (id, t) in specs {
        let preset = animation_preset(id);
        if let Some(points) = preset.as_ref().and_then(|p| p.curves.get(key)) {
            if value_range(points) == 0. && points[0].value == identity(key) {
                continue;
            }
            let v = curve(points, &t);
            values.push(if scale {
                format!("({v})/100")
            } else if key.starts_with("Position") {
                format!("({v})-0.5")
            } else {
                v
            });
        }
    }
    if values.is_empty() {
        if scale {
            "1".into()
        } else {
            "0".into()
        }
    } else {
        format!("({})", values.join(if scale { ")*(" } else { ")+(" }))
    }
}
#[cfg(test)]
#[path = "animation_bezier_tests.rs"]
mod bezier_tests;
#[cfg(test)]
#[path = "animation_curve_tests.rs"]
mod curve_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        media,
        render::{plan::RenderClip, video},
        AnimationSettings, Project, Properties,
    };
    #[test]
    fn every_animation_renders_at_bounded_dimensions_and_fades_have_alpha() {
        let ffmpeg =
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
        let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let catalog: Vec<serde_json::Value> = serde_json::from_str(include_str!(
            "../../../../src/features/library/catalog/animation-presets.json"
        ))
        .unwrap();
        let project = Project {
            width: 64,
            height: 64,
            ..Default::default()
        };
        let mut faded = Vec::new();
        for preset in catalog {
            let id = preset["id"].as_str().unwrap();
            let mut animation = AnimationSettings::default();
            match preset["scene"].as_str().unwrap() {
                "keyframe" => animation.keyframe = id.into(),
                "animation_scene_in" => animation.in_preset = id.into(),
                _ => animation.out_preset = id.into(),
            }
            let clip = Clip {
                id: "animation-test".into(),
                media_id: None,
                name: "Animation".into(),
                start: 0,
                duration: 60,
                source_in: 0.,
                link: None,
                audio_enabled: false,
                props: Properties {
                    animation: Some(Box::new(animation)),
                    ..Default::default()
                },
                title: None,
                transition: None,
            };
            let rc = RenderClip {
                clip,
                track_id: "video".into(),
                kind: "video".into(),
                source: String::new(),
                width: 64,
                height: 64,
                audible: false,
                preview_ready: true,
            };
            for offset in [0, 30, 59] {
                let chain = video::layer(&video::VideoInput {
                    index: 0,
                    source_index: None,
                    clip: &rc,
                    project: &project,
                    size: (64, 64),
                    start: offset,
                    frames: 1,
                    lut: None,
                    mask: None,
                })
                .unwrap()
                .chain;
                let args = media::strings(&[
                    "-v",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=c=white:s=64x64:d=0.1",
                    "-filter_complex",
                    &chain,
                    "-map",
                    "[v0]",
                    "-frames:v",
                    "1",
                    "-f",
                    "rawvideo",
                    "-pix_fmt",
                    "rgba",
                    "pipe:1",
                ]);
                let pixels = media::capture(&ffmpeg, &args, &cancel, 64 * 64 * 4)
                    .unwrap_or_else(|e| panic!("{} at {offset}: {e}", preset["name"]));
                assert_eq!(pixels.len(), 64 * 64 * 4);
                if preset["name"] == "Fade in" && preset["scene"] == "keyframe" {
                    faded.push(pixels[(32 * 64 + 32) * 4 + 3]);
                }
            }
        }
        assert_eq!(faded[0], 0);
        assert!(faded[1] > 110 && faded[1] < 145);
        assert!(faded[2] > 245);
    }
    #[test]
    fn keyframes_drive_opacity_and_position_in_export() {
        let ffmpeg =
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
        let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let project = Project {
            width: 64,
            height: 64,
            ..Default::default()
        };
        let key = |at: f64, value: f64| crate::PropertyKeyframe {
            at,
            value,
            ease: String::new(),
            curve: None,
        };
        let fps = project.fps.fps();
        let keys = crate::Keyframes {
            opacity: vec![key(0., 0.), key(59. / fps, 1.)],
            x: vec![key(0., -16.), key(59. / fps, 16.)],
            scale: vec![key(0., 0.5)],
            ..Default::default()
        };
        let rc = RenderClip {
            clip: Clip {
                id: "keyed".into(),
                media_id: None,
                name: "Keyed".into(),
                start: 0,
                duration: 60,
                source_in: 0.,
                link: None,
                audio_enabled: false,
                props: Properties {
                    keyframes: Some(Box::new(keys)),
                    ..Default::default()
                },
                title: None,
                transition: None,
            },
            track_id: "video".into(),
            kind: "video".into(),
            source: String::new(),
            width: 64,
            height: 64,
            audible: false,
            preview_ready: true,
        };
        let frame = |offset: i64| {
            let chain = video::layer(&video::VideoInput {
                index: 0,
                source_index: None,
                clip: &rc,
                project: &project,
                size: (64, 64),
                start: offset,
                frames: 1,
                lut: None,
                mask: None,
            })
            .unwrap()
            .chain;
            let args = media::strings(&[
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=white:s=64x64:d=0.1",
                "-filter_complex",
                &chain,
                "-map",
                "[v0]",
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "pipe:1",
            ]);
            media::capture(&ffmpeg, &args, &cancel, 64 * 64 * 4).unwrap()
        };
        let alpha = |pixels: &[u8], x: usize| pixels[(32 * 64 + x) * 4 + 3];
        let start = frame(0);
        let end = frame(59);
        // Half-size layer centered 16 px left at the start: covers x 0..32.
        assert_eq!(alpha(&start, 16), 0, "fully transparent at the first key");
        let visible = |pixels: &[u8]| {
            (0..64)
                .filter(|x| alpha(pixels, *x) > 200)
                .collect::<Vec<_>>()
        };
        let shown = visible(&end);
        assert!(!shown.is_empty(), "opaque at the last key");
        assert!(
            shown[0] >= 30 && *shown.last().unwrap() <= 63,
            "moved right: {shown:?}"
        );
    }
}
