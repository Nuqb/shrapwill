use super::*;

fn value(text: &str, frame: f64) -> f64 {
    Expression::parse(text, &["in"])
        .unwrap()
        .value(&[frame], &mut Registers::default())
}

#[test]
fn evaluates_the_functions_export_writes_like_ffmpeg() {
    assert_eq!(value("1+2*3-4/2", 0.), 5.);
    assert_eq!(value("-(in-1)*0.5", 4.), -1.5);
    assert_eq!(value("if(lte((in),3),10,if(gt(in,5),30,20))", 4.), 20.);
    assert_eq!(value("clip((in-2)/4,0,1)", 9.), 1.);
    // FFmpeg's remainder follows the divisor's sign.
    assert_eq!(value("mod(in,4)", -1.), 3.);
    assert_eq!(value("max(min(in,2),1)+between(in,0,5)", 5.), 3.);
    assert!((value("cos(PI*in)+sin(0)", 1.) + 1.).abs() < 1e-12);
    assert_eq!(value("st(1,in*2);st(2,ld(1)+1);ld(1)*ld(2)", 3.), 42.);
}

#[test]
fn rejects_what_it_cannot_evaluate() {
    for text in ["", "1+", "random(0)", "in(", "unknown", "1 2", "ld(12)"] {
        assert!(Expression::parse(text, &["in"]).is_err(), "{text}");
    }
}

#[test]
fn tables_reproduce_every_frame_and_collapse_still_and_straight_runs() {
    let values: Vec<f64> = (0..300)
        .map(|n| match n {
            0..=99 => 12.5,
            100..=149 => 12.5 + (f64::from(n - 99) / 8.).sin() * 400.,
            _ => f64::from(n) * 0.75,
        })
        .collect();
    let text = table(&values, "in", 1, 0.004);
    let parsed = Expression::parse(&text, &["in"]).unwrap();
    for (index, expected) in values.iter().enumerate() {
        let actual = parsed.value(&[index as f64 + 1.], &mut Registers::default());
        assert!((actual - expected).abs() < 0.0045, "{index}: {actual}");
    }
    // Only the curve needs per-frame entries.
    assert!(text.len() < 2000, "{} characters", text.len());
    assert_eq!(table(&[3.; 900], "in", 1, 0.004), "3");
    assert!(table(&[0., 2., 4., 6.], "in", 1, 0.004).len() < 16);
}
