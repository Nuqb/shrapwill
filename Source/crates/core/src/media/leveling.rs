//! Automatic leveling: volume changes over time that bring loud passages down
//! to a track's typical loudness, leave passages near it alone and lift clearly
//! quiet ones a little. Pauses and background noise are never raised.
use super::loudness::STEP;

/// Readings quieter than this are silence and never count toward a level.
const FLOOR_LUFS: f64 = -50.;
/// Passages this far below the target are pauses or background: never raised.
const PAUSE_BELOW: f64 = 20.;
/// Passages louder than target + this come down to it.
const LOUD_ABOVE: f64 = 2.;
/// Passages quieter than target - this come up to it.
const QUIET_BELOW: f64 = 5.;
const MAX_BOOST: f64 = 6.;
const MAX_CUT: f64 = 24.;
/// Automatic targets stay within a range suited to speech and mixed media.
const TARGET_RANGE: (f64, f64) = (-24., -16.);
/// Seconds of audio averaged around each reading (centered).
const WINDOW: f64 = 3.;
/// Upper bound on volume keyframes written for one clip.
const MAX_KEYS: usize = 150;
/// Changes smaller than this (dB) are not worth a keyframe.
const MIN_CHANGE: f64 = 1.;

/// Centered short-term loudness: the energy mean of momentary readings within ±1.5 s.
pub fn smoothed(momentary: &[f64]) -> Vec<f64> {
    let half = (WINDOW / STEP / 2.).round() as usize;
    let mut sums = Vec::with_capacity(momentary.len() + 1);
    sums.push(0.);
    for m in momentary {
        let energy = if m.is_finite() {
            10_f64.powf(m / 10.)
        } else {
            0.
        };
        sums.push(sums.last().unwrap() + energy);
    }
    (0..momentary.len())
        .map(|i| {
            let (start, end) = (i.saturating_sub(half), (i + half + 1).min(momentary.len()));
            let mean = (sums[end] - sums[start]) / (end - start) as f64;
            if mean > 0. {
                10. * mean.log10()
            } else {
                f64::NEG_INFINITY
            }
        })
        .collect()
}

/// Adds the clip's current volume (dB at clip-local seconds) to its readings.
pub fn with_gain(momentary: &[f64], gain_db: impl Fn(f64) -> f64) -> Vec<f64> {
    momentary
        .iter()
        .enumerate()
        .map(|(i, m)| m + gain_db(i as f64 * STEP))
        .collect()
}

/// Readings that carry program material: above the silence floor and within
/// 10 LU of the mean of those (the EBU R128 relative gate).
fn gated(levels: &[f64]) -> Vec<f64> {
    let active: Vec<f64> = levels.iter().copied().filter(|l| *l > FLOOR_LUFS).collect();
    if active.is_empty() {
        return active;
    }
    let mean = active.iter().map(|l| 10_f64.powf(l / 10.)).sum::<f64>() / active.len() as f64;
    let gate = 10. * mean.log10() - 10.;
    active.into_iter().filter(|l| *l >= gate).collect()
}

fn median(mut values: Vec<f64>) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    values.sort_by(f64::total_cmp);
    let mid = values.len() / 2;
    Some(if values.len().is_multiple_of(2) {
        (values[mid - 1] + values[mid]) / 2.
    } else {
        values[mid]
    })
}

/// A clip's typical loudness (LUFS) from its smoothed readings; `None` when silent.
pub fn typical(levels: &[f64]) -> Option<f64> {
    median(gated(levels)).map(|l| (l * 10.).round() / 10.)
}

/// The shared target: the typical loudness of all clips together, within a practical range.
pub fn track_target(clips: &[Vec<f64>]) -> Option<f64> {
    let all: Vec<f64> = clips.iter().flat_map(|levels| gated(levels)).collect();
    median(all).map(|l| ((l * 2.).round() / 2.).clamp(TARGET_RANGE.0, TARGET_RANGE.1))
}

/// Volume change (dB) wanted at one smoothed reading; `held` is the previous change.
fn change(level: f64, target: f64, held: f64) -> f64 {
    if is_pause(level, target) {
        held.min(0.)
    } else if level > target + LOUD_ABOVE {
        (target + LOUD_ABOVE - level).max(-MAX_CUT)
    } else if level < target - QUIET_BELOW {
        (target - QUIET_BELOW - level).min(MAX_BOOST)
    } else {
        0.
    }
}

fn is_pause(level: f64, target: f64) -> bool {
    !level.is_finite() || level < FLOOR_LUFS || level < target - PAUSE_BELOW
}

/// Readings within half a window of a pause, where fades in and out of
/// silence would otherwise look like quiet speech.
fn near_pause(levels: &[f64], target: f64) -> Vec<bool> {
    let half = (WINDOW / STEP / 2.).round() as usize;
    let mut near = vec![false; levels.len()];
    for (i, level) in levels.iter().enumerate() {
        if is_pause(*level, target) {
            let end = (i + half + 1).min(levels.len());
            near[i.saturating_sub(half)..end].fill(true);
        }
    }
    near
}

/// Volume adjustments as `[clip-local seconds, dB]` keys; empty when the clip is already even.
pub fn envelope(levels: &[f64], target: f64, duration: f64) -> Vec<[f64; 2]> {
    let near = near_pause(levels, target);
    let mut held = 0.;
    let changes: Vec<f64> = levels
        .iter()
        .zip(near)
        .map(|(level, near)| {
            held = change(*level, target, held);
            if near {
                held = held.min(0.);
            }
            held
        })
        .collect();
    if changes.iter().all(|c| c.abs() < MIN_CHANGE) || duration <= 0. {
        return vec![];
    }
    let points = buckets(&changes, duration);
    let mut keys = vec![points[0]];
    simplify(&points, &mut keys);
    keys
}

/// One point per bucket, keeping the strongest cut (or weakest lift) inside it.
fn buckets(changes: &[f64], duration: f64) -> Vec<[f64; 2]> {
    let size = (duration / (MAX_KEYS / 2) as f64).max(0.5);
    let per = ((size / STEP).round() as usize).max(1);
    changes
        .chunks(per)
        .enumerate()
        .map(|(i, chunk)| {
            let at = ((i as f64 + 0.5) * per as f64 * STEP).min(duration);
            let value = chunk.iter().copied().fold(f64::INFINITY, f64::min);
            [(at * 1000.).round() / 1000., (value * 10.).round() / 10.]
        })
        .collect()
}

/// Ramer–Douglas–Peucker: keeps the points needed to stay within half a
/// decibel of the full curve. `keys` already holds the first point.
fn simplify(points: &[[f64; 2]], keys: &mut Vec<[f64; 2]>) {
    let (first, last) = (points[0], points[points.len() - 1]);
    if points.len() < 2 {
        return;
    }
    let slope = (last[1] - first[1]) / (last[0] - first[0]).max(1e-9);
    let farthest = points[1..points.len() - 1]
        .iter()
        .enumerate()
        .map(|(i, p)| (i + 1, (p[1] - (first[1] + slope * (p[0] - first[0]))).abs()))
        .max_by(|a, b| a.1.total_cmp(&b.1));
    match farthest {
        Some((index, distance)) if distance > MIN_CHANGE / 2. => {
            simplify(&points[..=index], keys);
            simplify(&points[index..], keys);
        }
        _ => keys.push(last),
    }
}

#[cfg(test)]
mod tests;
