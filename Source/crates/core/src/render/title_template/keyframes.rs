//! Keyframe evaluation for layered-title transform channels.
use crate::model::{Interpolation, Keyframe, LayerKeyframes, LayerTransform};

/// Value of a keyframed channel at template time `t`; `fallback` applies when it has no keys.
/// Times outside the keyed range hold the first or last value.
pub fn evaluate(keys: &[Keyframe], t: f64, fallback: f64) -> f64 {
    let (Some(first), Some(last)) = (keys.first(), keys.last()) else {
        return fallback;
    };
    if t <= first.time {
        return first.value;
    }
    if t >= last.time {
        return last.value;
    }
    let next = keys.partition_point(|key| key.time <= t);
    let (a, b) = (&keys[next - 1], &keys[next]);
    let span = (b.time - a.time).max(1e-9);
    let s = (t - a.time) / span;
    match a.interpolation {
        Interpolation::Hold => a.value,
        Interpolation::Linear => a.value + (b.value - a.value) * s,
        Interpolation::Bezier => hermite(
            (a.value, a.out_slope * span),
            (b.value, b.in_slope * span),
            s,
        ),
    }
}

/// Cubic Hermite segment with tangents already scaled to the segment length.
fn hermite((p0, m0): (f64, f64), (p1, m1): (f64, f64), s: f64) -> f64 {
    let s2 = s * s;
    let s3 = s2 * s;
    (2. * s3 - 3. * s2 + 1.) * p0
        + (s3 - 2. * s2 + s) * m0
        + (-2. * s3 + 3. * s2) * p1
        + (s3 - s2) * m1
}

/// The layer transform with every keyframed channel evaluated at `t`.
pub fn transform_at(base: &LayerTransform, keys: &LayerKeyframes, t: f64) -> LayerTransform {
    LayerTransform {
        x: evaluate(&keys.x, t, base.x),
        y: evaluate(&keys.y, t, base.y),
        scale_x: evaluate(&keys.scale_x, t, base.scale_x),
        scale_y: evaluate(&keys.scale_y, t, base.scale_y),
        rotation: evaluate(&keys.rotation, t, base.rotation),
        opacity: evaluate(&keys.opacity, t, base.opacity).clamp(0., 1.),
    }
}
