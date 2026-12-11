//! Named keyframe curves and drawn (custom) curves. Progress `u` runs 0..1 between
//! two keys; the result may leave 0..1 for curves that overshoot.
//! The preview evaluates the same table in `src/features/preview/easing.ts`; keep the
//! names, numbers and formulas in step.

#[derive(Clone, Copy)]
enum Shape {
    Linear,
    /// Smoothstep, the original "ease in and out".
    Smooth,
    Hold,
    /// CSS-style `cubic-bezier(x1, y1, x2, y2)`.
    Bezier([f64; 4]),
    BounceOut,
    BounceIn,
    SpringOut,
    SpringIn,
}

const PRESETS: [(&str, Shape); 20] = [
    ("", Shape::Linear),
    ("easeIn", Shape::Bezier([0.42, 0., 1., 1.])),
    ("easeOut", Shape::Bezier([0., 0., 0.58, 1.])),
    ("ease", Shape::Smooth),
    ("hold", Shape::Hold),
    ("sineIn", Shape::Bezier([0.12, 0., 0.39, 0.])),
    ("sineOut", Shape::Bezier([0.61, 1., 0.88, 1.])),
    ("sineInOut", Shape::Bezier([0.37, 0., 0.63, 1.])),
    ("glide", Shape::Bezier([0.83, 0., 0.17, 1.])),
    ("expoIn", Shape::Bezier([0.7, 0., 0.84, 0.])),
    ("expoOut", Shape::Bezier([0.16, 1., 0.3, 1.])),
    ("expoInOut", Shape::Bezier([0.87, 0., 0.13, 1.])),
    ("brake", Shape::Bezier([0., 0.55, 0.45, 1.])),
    ("backIn", Shape::Bezier([0.36, 0., 0.66, -0.56])),
    ("backOut", Shape::Bezier([0.34, 1.56, 0.64, 1.])),
    ("backInOut", Shape::Bezier([0.68, -0.6, 0.32, 1.6])),
    ("bounceOut", Shape::BounceOut),
    ("bounceIn", Shape::BounceIn),
    ("elasticOut", Shape::SpringOut),
    ("elasticIn", Shape::SpringIn),
];

/// The `ease` value of a key whose curve is drawn by hand in `curve`.
pub const CUSTOM: &str = "custom";

fn shape(ease: &str) -> Option<Shape> {
    PRESETS
        .iter()
        .find(|(name, _)| *name == ease)
        .map(|(_, s)| *s)
}

/// Progress toward the next key for `ease` (and `curve` when it is custom).
pub fn progress(ease: &str, curve: Option<[f64; 4]>, u: f64) -> f64 {
    let u = u.clamp(0., 1.);
    if ease == CUSTOM {
        return curve.map_or(u, |handles| cubic_bezier(handles, u));
    }
    match shape(ease).unwrap_or(Shape::Linear) {
        Shape::Linear => u,
        Shape::Smooth => u * u * (3. - 2. * u),
        Shape::Hold => 0.,
        Shape::Bezier(handles) => cubic_bezier(handles, u),
        Shape::BounceOut => bounce_out(u),
        Shape::BounceIn => 1. - bounce_out(1. - u),
        Shape::SpringOut => spring_out(u),
        Shape::SpringIn => 1. - spring_out(1. - u),
    }
}

/// Linear, smoothstep and hold are written to export as exact formulas; every
/// other curve is sampled into short straight pieces.
pub fn is_exact(ease: &str) -> bool {
    matches!(ease, "" | "ease" | "hold")
}

/// A known curve name, with drawn handles present (and sane) exactly when it is custom.
pub fn is_valid(ease: &str, curve: Option<[f64; 4]>) -> bool {
    match (ease == CUSTOM, curve) {
        (true, Some(handles)) => valid_handles(handles),
        (true, None) => false,
        (false, None) => shape(ease).is_some(),
        (false, Some(_)) => false,
    }
}

fn valid_handles([x1, y1, x2, y2]: [f64; 4]) -> bool {
    [x1, x2].iter().all(|x| (0.0..=1.).contains(x))
        && [y1, y2].iter().all(|y| (-2.0..=3.).contains(y))
}

/// `cubic-bezier` from (0,0) to (1,1): finds the curve parameter whose x is `u` by
/// bisection (x is monotonic because both handle x values lie in 0..1).
fn cubic_bezier([x1, y1, x2, y2]: [f64; 4], u: f64) -> f64 {
    let (cx, cy) = (3. * x1, 3. * y1);
    let (bx, by) = (3. * (x2 - x1) - cx, 3. * (y2 - y1) - cy);
    let (ax, ay) = (1. - cx - bx, 1. - cy - by);
    let (mut lo, mut hi, mut t) = (0., 1., u);
    for _ in 0..40 {
        let x = ((ax * t + bx) * t + cx) * t;
        if (x - u).abs() < 1e-6 {
            break;
        }
        if x < u {
            lo = t;
        } else {
            hi = t;
        }
        t = (lo + hi) / 2.;
    }
    ((ay * t + by) * t + cy) * t
}

fn bounce_out(u: f64) -> f64 {
    const N: f64 = 7.5625;
    const D: f64 = 2.75;
    if u < 1. / D {
        N * u * u
    } else if u < 2. / D {
        let v = u - 1.5 / D;
        N * v * v + 0.75
    } else if u < 2.5 / D {
        let v = u - 2.25 / D;
        N * v * v + 0.9375
    } else {
        let v = u - 2.625 / D;
        N * v * v + 0.984375
    }
}

fn spring_out(u: f64) -> f64 {
    if u <= 0. || u >= 1. {
        return u;
    }
    2f64.powf(-10. * u) * ((u * 10. - 0.75) * (2. * std::f64::consts::PI / 3.)).sin() + 1.
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-4
    }

    #[test]
    fn every_preset_starts_at_zero_and_ends_at_one() {
        for (name, _) in PRESETS.iter().filter(|(name, _)| *name != "hold") {
            assert!(close(progress(name, None, 0.), 0.), "{name} start");
            assert!(close(progress(name, None, 1.), 1.), "{name} end");
        }
        assert_eq!(progress("hold", None, 0.99), 0.);
    }

    #[test]
    fn values_match_the_preview_table() {
        // The same numbers are asserted in src/features/preview/easing.test.ts.
        assert!(close(progress("ease", None, 0.25), 0.15625));
        assert!(close(progress("easeIn", None, 0.5), 0.3154));
        assert!(close(progress("backOut", None, 0.5), 1.0874));
        assert!(close(progress("bounceOut", None, 0.5), 0.765625));
        assert!(close(progress("elasticOut", None, 0.3), 0.875));
        assert!(close(
            progress(CUSTOM, Some([0.25, 0.1, 0.25, 1.]), 0.5),
            0.8024
        ));
    }

    #[test]
    fn validation_requires_handles_only_for_custom_curves() {
        assert!(is_valid("backOut", None));
        assert!(!is_valid("wobble", None));
        assert!(is_valid(CUSTOM, Some([0.2, -0.5, 0.8, 1.4])));
        assert!(!is_valid(CUSTOM, None));
        assert!(!is_valid(CUSTOM, Some([1.2, 0., 0.5, 1.])));
        assert!(!is_valid("ease", Some([0.2, 0., 0.8, 1.])));
    }
}
