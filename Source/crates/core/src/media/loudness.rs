//! Loudness measurement over time (EBU R128 momentary loudness) for automatic leveling.
use super::*;
use crate::AudioSettings;

/// Seconds between momentary loudness readings.
pub const STEP: f64 = 0.1;
/// Readings longer than this many hours are refused to bound memory.
const MAX_READINGS: usize = 6 * 60 * 60 * 10;

pub struct LoudnessRequest<'a> {
    pub ffmpeg: &'a Path,
    pub source: &'a Path,
    pub source_in: f64,
    pub duration: f64,
    pub settings: &'a AudioSettings,
    pub cancel: &'a Cancel,
}

/// Momentary loudness (LUFS, 400 ms window) every [`STEP`] seconds of the clip,
/// after its own audio effects but without Auto normalize. Clip volume is not included.
pub fn measure(r: LoudnessRequest<'_>) -> Result<Vec<f64>, String> {
    if !r.source_in.is_finite() || r.source_in < 0. || !r.duration.is_finite() || r.duration <= 0. {
        return Err("Invalid audio timing.".into());
    }
    let chain = audio::filters(&AudioSettings {
        normalize: false,
        ..r.settings.clone()
    })?;
    let filter = format!("{chain},ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.M:file=-");
    let args = strings(&[
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        "2",
        "-ss",
        &r.source_in.to_string(),
        "-t",
        &r.duration.to_string(),
        "-i",
        &r.source.to_string_lossy(),
        "-map",
        "0:a:0",
        "-vn",
        "-af",
        &filter,
        "-f",
        "null",
        "-",
    ]);
    let readings = capture_with(r.ffmpeg, &args, r.cancel, |out| {
        let mut readings = Vec::new();
        for line in BufReader::new(out).lines() {
            if let Some(value) = line?.strip_prefix("lavfi.r128.M=") {
                if readings.len() < MAX_READINGS {
                    readings.push(value.trim().parse::<f64>().unwrap_or(f64::NEG_INFINITY));
                }
            }
        }
        Ok(readings)
    })?;
    Ok(readings)
}
