use super::*;

/// Momentary readings: `seconds` of audio at `lufs`.
fn steady(lufs: f64, seconds: f64) -> Vec<f64> {
    vec![lufs; (seconds / STEP).round() as usize]
}
fn change_at(keys: &[[f64; 2]], seconds: f64) -> f64 {
    let keys: Vec<_> = keys
        .iter()
        .map(|[at, value]| crate::PropertyKeyframe {
            at: *at,
            value: *value,
            ease: String::new(),
            curve: None,
        })
        .collect();
    crate::model::keyframes::value_at(&keys, seconds).unwrap_or(0.)
}

#[test]
fn smoothing_keeps_steady_levels_and_spreads_a_burst() {
    let even = smoothed(&steady(-20., 10.));
    assert!(even.iter().all(|l| (l + 20.).abs() < 1e-9));
    let mut burst = steady(-30., 10.);
    burst[50] = -10.;
    let s = smoothed(&burst);
    assert!(s[50] > -30. && s[50] < -10.);
    assert!((s[0] + 30.).abs() < 1e-9);
}

#[test]
fn target_is_the_typical_level_and_ignores_silence_and_background() {
    let speech = steady(-19., 30.);
    let mut with_pauses = steady(-21., 20.);
    with_pauses.extend(steady(-70., 20.));
    assert_eq!(track_target(&[speech.clone(), with_pauses]), Some(-19.));
    assert_eq!(track_target(&[steady(-70., 5.)]), None);
    assert_eq!(track_target(&[steady(-8., 5.)]), Some(-16.));
    assert_eq!(typical(&speech), Some(-19.));
    assert_eq!(typical(&steady(f64::NEG_INFINITY, 5.)), None);
}

#[test]
fn audio_near_the_target_is_left_alone() {
    for lufs in [-18., -22., -24.5, -18.5] {
        assert!(envelope(&steady(lufs, 20.), -20., 20.).is_empty(), "{lufs}");
    }
}

#[test]
fn only_the_loud_part_of_a_clip_comes_down() {
    let mut levels = steady(-20., 10.);
    levels.extend(steady(-8., 10.));
    levels.extend(steady(-20., 10.));
    let keys = envelope(&smoothed(&levels), -20., 30.);
    assert!(!keys.is_empty());
    assert!((change_at(&keys, 15.) + 10.).abs() < 0.2);
    assert!(change_at(&keys, 3.).abs() < 0.2);
    assert!(change_at(&keys, 27.).abs() < 0.2);
}

#[test]
fn quiet_speech_is_lifted_a_little_but_pauses_never_are() {
    let quiet = envelope(&steady(-34., 10.), -20., 10.);
    assert!((change_at(&quiet, 5.) - 6.).abs() < 0.2);
    let mut paused = steady(-20., 10.);
    paused.extend(steady(-48., 10.));
    let keys = envelope(&smoothed(&paused), -20., 20.);
    assert!(keys.iter().all(|[_, value]| *value <= 0.), "{keys:?}");
}

#[test]
fn keys_are_bounded_ordered_and_track_the_current_volume() {
    let levels: Vec<f64> = (0..36_000)
        .map(|i| if (i / 600) % 2 == 0 { -8. } else { -20. })
        .collect();
    let keys = envelope(&smoothed(&levels), -20., 3600.);
    assert!(keys.len() <= MAX_KEYS);
    assert!(keys.windows(2).all(|w| w[0][0] < w[1][0]));
    let louder = with_gain(&steady(-20., 1.), |_| 6.);
    assert!(louder.iter().all(|l| (l + 14.).abs() < 1e-9));
}
