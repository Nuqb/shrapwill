use super::*;
use crate::media;

fn bounce() -> Vec<CurveKey> {
    // Ease-out overshoot followed by an accelerating arrival.
    vec![
        CurveKey {
            out_handle: Some([0.2, 1.6]),
            ..CurveKey::linear(0., 0.)
        },
        CurveKey {
            in_handle: Some([0.35, 1.3]),
            out_handle: Some([0.55, 0.6]),
            ..CurveKey::linear(0.5, 0.9)
        },
        CurveKey {
            in_handle: Some([0.95, 1.0]),
            ..CurveKey::linear(1., 1.)
        },
    ]
}
fn interpolate(points: &[[f64; 2]], t: f64) -> f64 {
    let i = points
        .windows(2)
        .position(|w| t <= w[1][0])
        .unwrap_or(points.len() - 2);
    let (a, b) = (points[i], points[i + 1]);
    a[1] + (b[1] - a[1]) * ((t - a[0]) / (b[0] - a[0]).max(1e-12)).clamp(0., 1.)
}

#[test]
fn bezier_samples_stay_within_one_percent_of_the_curve() {
    let keys = bounce();
    let points = sample(&keys);
    let range = 1.6;
    let worst = (0..=4000)
        .map(|i| i as f64 / 4000.)
        .map(|t| (interpolate(&points, t) - curve_value(&keys, t)).abs())
        .fold(0., f64::max);
    assert!(worst <= 0.01 * range, "worst error {worst}");
    assert!(points.len() < 200, "sampled into {} points", points.len());
    assert!(points.windows(2).all(|w| w[0][0] < w[1][0]));
}

#[test]
fn linear_keys_keep_the_original_expression() {
    let points = [[0., 0.], [0.4, 0.8], [1., 1.]];
    let keys: Vec<CurveKey> = points
        .iter()
        .map(|p| CurveKey::linear(p[0], p[1]))
        .collect();
    assert_eq!(curve(&keys, "T"), linear_curve(&points, "T"));
    assert_eq!(sample(&keys), points.to_vec());
    for preset in [
        "{A878EC0E-7104-4ded-AD3C-946BE84412C1}",
        "{B62F36A8-847C-4423-A95A-5C74E22F7860}",
    ] {
        let preset = animation_preset(preset).unwrap();
        for keys in preset.curves.values() {
            assert!(is_linear(keys));
            let points: Vec<[f64; 2]> = keys.iter().map(|k| [k.time, k.value]).collect();
            assert_eq!(curve(keys, "T"), linear_curve(&points, "T"));
        }
    }
}

#[test]
fn ffmpeg_evaluates_the_sampled_tree_like_the_curve() {
    let ffmpeg =
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe");
    let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let keys = bounce();
    let frames = 21;
    let expression = curve(&keys, &format!("N/{}", frames - 1));
    let script = std::env::temp_dir().join(format!("shrapwill-bezier-{}.txt", std::process::id()));
    std::fs::write(
        &script,
        format!(
            "color=c=black:s=2x2:r=10:d=3,format=gray,geq=lum='clip(100*({expression}),0,255)'"
        ),
    )
    .unwrap();
    let args = media::strings(&[
        "-v",
        "error",
        "-filter_complex_script",
        &script.to_string_lossy(),
        "-frames:v",
        &frames.to_string(),
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "pipe:1",
    ]);
    let pixels = media::capture(&ffmpeg, &args, &cancel, 2 * 2 * frames).unwrap();
    let _ = std::fs::remove_file(&script);
    for frame in 0..frames {
        let t = frame as f64 / (frames - 1) as f64;
        let expected = (100. * curve_value(&keys, t)).clamp(0., 255.);
        let rendered = pixels[frame * 4] as f64;
        assert!(
            (rendered - expected).abs() <= 2.6,
            "t={t}: {rendered} vs {expected}"
        );
    }
}
