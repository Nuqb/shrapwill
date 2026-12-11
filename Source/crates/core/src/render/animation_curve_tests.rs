//! Export of keyframe curves that FFmpeg expressions cannot write as one formula.
use super::*;

#[test]
fn preset_curves_export_as_sampled_pieces_that_follow_the_curve() {
    let key = |at: f64, value: f64, ease: &str| crate::PropertyKeyframe {
        at,
        value,
        ease: ease.into(),
        curve: None,
    };
    let (a, b) = (key(0., 0., "backOut"), key(1., 100., ""));
    let points = curve_points(&a, &b, 0., 30.);
    assert_eq!(points.len(), CURVE_PIECES + 1);
    assert_eq!(points[0], [0., 0.]);
    assert!((points[CURVE_PIECES][1] - 100.).abs() < 1e-6);
    // Overshoot goes past the end value before settling.
    assert!(points.iter().any(|p| p[1] > 100.5));
    let expression = keyed(&[a, b], 30., "N").unwrap();
    assert!(expression.matches("if(lte").count() > 10, "{expression}");
    let linear = keyed(&[key(0., 0., ""), key(1., 100., "")], 30., "N").unwrap();
    assert_eq!(
        linear.matches("if(lte").count(),
        2,
        "linear stays one formula"
    );
}

#[test]
fn thousands_of_keys_stay_shallow_and_keep_their_order() {
    use crate::render::expression::{Expression, Registers};
    let keys: Vec<_> = (0..3000)
        .map(|n| crate::PropertyKeyframe {
            at: f64::from(n),
            value: f64::from(n % 7),
            ease: String::new(),
            curve: None,
        })
        .collect();
    let text = keyed(&keys, 1., "N").unwrap();
    let (mut depth, mut deepest) = (0_i32, 0);
    for c in text.chars() {
        depth += i32::from(c == '(') - i32::from(c == ')');
        deepest = deepest.max(depth);
    }
    assert!(deepest < 40, "{deepest} levels");
    let expression = Expression::parse(&text, &["N"]).unwrap();
    for (at, expected) in [
        (-5., 0.),
        (0., 0.),
        (3.5, 3.5),
        (6.5, 3.),
        (2999., 3.),
        (4000., 3.),
    ] {
        let value = expression.value(&[at], &mut Registers::default());
        assert!((value - expected).abs() < 1e-9, "{at}: {value}");
    }
}
