//! Automatic leveling: volume changes keyframed on top of each clip's own volume.
use super::super::keyframes::{value_at, MAX_KEYS};
use super::super::*;

/// Largest automatic cut and lift accepted, in dB.
const CHANGE_RANGE: std::ops::RangeInclusive<f64> = -30.0..=12.0;

pub(super) fn apply(p: &mut Project, levels: Vec<ClipLevel>) -> Result<(), String> {
    if levels.is_empty() {
        return Err("No clips with audio to level.".into());
    }
    let ids: Vec<String> = levels.iter().map(|l| l.id.clone()).collect();
    ensure_unlocked(p, &ids)?;
    for level in &levels {
        let (_, clip) = p.clip(&level.id).ok_or("Clip not found.")?;
        let has_sound = |media: &str| p.assets.iter().any(|a| a.id == media && a.has_audio);
        if !clip.audio_enabled || !clip.media_id.as_deref().is_some_and(has_sound) {
            return Err(format!("{} has no audio to level.", clip.name));
        }
        check_changes(&level.keys, p.fps.seconds(clip.duration))?;
    }
    for level in levels {
        add_changes(&mut find_mut(p, &level.id)?.props, &level.keys)?;
    }
    Ok(())
}

fn check_changes(keys: &[[f64; 2]], seconds: f64) -> Result<(), String> {
    let ordered = keys.windows(2).all(|w| w[0][0] < w[1][0]);
    let in_range = keys.iter().all(|[at, db]| {
        at.is_finite() && (0. ..=seconds + 0.05).contains(at) && CHANGE_RANGE.contains(db)
    });
    if keys.len() > MAX_KEYS || !ordered || !in_range {
        return Err("The automatic volume changes are not valid for this clip.".into());
    }
    Ok(())
}

/// Merges the changes into the clip's volume keyframes: each existing key keeps its
/// curve, and every key's value becomes the clip's volume there plus the change.
fn add_changes(props: &mut Properties, changes: &[[f64; 2]]) -> Result<(), String> {
    props.audio.normalize = false;
    if changes.is_empty() {
        return Ok(());
    }
    let adjust: Vec<PropertyKeyframe> = changes.iter().map(|[at, db]| linear(*at, *db)).collect();
    let base = props.gain_db;
    let keyframes = props.keyframes.get_or_insert_with(Default::default);
    let existing = std::mem::take(&mut keyframes.gain_db);
    let mut times: Vec<f64> = existing
        .iter()
        .map(|k| k.at)
        .chain(adjust.iter().map(|k| k.at))
        .collect();
    times.sort_by(f64::total_cmp);
    times.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
    if times.len() > MAX_KEYS {
        keyframes.gain_db = existing;
        return Err("This clip already has too many volume keyframes to level.".into());
    }
    keyframes.gain_db = times
        .into_iter()
        .map(|at| {
            let own = existing.iter().find(|k| (k.at - at).abs() < 1e-6);
            let volume =
                value_at(&existing, at).unwrap_or(base) + value_at(&adjust, at).unwrap_or(0.);
            PropertyKeyframe {
                value: ((volume * 10.).round() / 10.).clamp(-60., 24.),
                ..own.cloned().unwrap_or_else(|| linear(at, 0.))
            }
        })
        .collect();
    Ok(())
}

fn linear(at: f64, value: f64) -> PropertyKeyframe {
    PropertyKeyframe {
        at,
        value,
        ease: String::new(),
        curve: None,
    }
}
