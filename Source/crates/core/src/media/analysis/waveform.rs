//! Waveform peaks, decoded in time segments that can run in parallel.
use super::super::*;
use std::ops::Range;

/// Decoding rate for waveform peaks: high enough to keep speech energy, which
/// a lower rate's anti-alias filter would remove.
const RATE: f64 = 8000.;
/// Segments are about a minute of audio, so long media decode in parallel.
const SEGMENT_SECONDS: f64 = 60.;
const MAX_SEGMENTS: usize = 16;

/// Peaks per asset: about ten per second, bounded so project files stay small.
pub(super) fn bucket_count(duration: f64) -> usize {
    ((duration * 10.).ceil() as usize).clamp(1800, 6000)
}

/// How an asset's peaks divide into buckets and decoding segments.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct WavePlan {
    pub buckets: usize,
    pub bucket_samples: usize,
    pub segments: usize,
}

pub(super) fn plan(duration: f64) -> WavePlan {
    let samples = ((duration.max(0.) * RATE).ceil() as usize).max(1);
    let bucket_samples = samples.div_ceil(bucket_count(duration)).max(1);
    let buckets = samples.div_ceil(bucket_samples);
    let segments = ((duration / SEGMENT_SECONDS).ceil() as usize).clamp(1, MAX_SEGMENTS);
    WavePlan {
        buckets,
        bucket_samples,
        segments: segments.min(buckets),
    }
}

/// Buckets filled by one segment; segments tile the whole bucket range.
pub(super) fn segment_buckets(plan: WavePlan, segment: usize) -> Range<usize> {
    plan.buckets * segment / plan.segments..plan.buckets * (segment + 1) / plan.segments
}

struct PeakBuckets {
    size: usize,
    peaks: Vec<f32>,
    peak: u16,
    filled: usize,
}
impl PeakBuckets {
    fn add(&mut self, low: u8, high: u8) {
        if self.filled == self.size {
            self.peaks.push(quantize(self.peak));
            (self.peak, self.filled) = (0, 0);
        }
        self.peak = self
            .peak
            .max(i16::from_le_bytes([low, high]).unsigned_abs());
        self.filled += 1;
    }
    fn finish(mut self) -> Vec<f32> {
        if self.filled > 0 {
            self.peaks.push(quantize(self.peak));
        }
        self.peaks
    }
}

/// Streams signed 16-bit mono samples and keeps the peak of each bucket.
pub(super) fn read_peaks(mut out: impl Read, size: usize) -> std::io::Result<Vec<f32>> {
    let mut buckets = PeakBuckets {
        size,
        peaks: vec![],
        peak: 0,
        filled: 0,
    };
    let mut buffer = vec![0u8; 64 * 1024];
    let mut carry: Option<u8> = None;
    loop {
        let read = out.read(&mut buffer)?;
        if read == 0 {
            return Ok(buckets.finish());
        }
        let mut bytes = &buffer[..read];
        if let Some(low) = carry.take() {
            buckets.add(low, bytes[0]);
            bytes = &bytes[1..];
        }
        let (pairs, rest) = bytes.as_chunks::<2>();
        for [low, high] in pairs {
            buckets.add(*low, *high);
        }
        carry = rest.first().copied();
    }
}

/// Three decimals is finer than any timeline row can draw and keeps JSON compact.
fn quantize(peak: u16) -> f32 {
    ((peak as f32 / 32768.) * 1000.).round() / 1000.
}

/// Peaks for one segment, exactly as many as the segment's bucket range.
pub(super) fn segment(
    ffmpeg: &Path,
    a: &MediaAsset,
    plan: WavePlan,
    index: usize,
    cancel: &Cancel,
) -> Result<Vec<f32>, String> {
    let range = segment_buckets(plan, index);
    let start = (range.start * plan.bucket_samples) as f64 / RATE;
    let length = (range.len() * plan.bucket_samples) as f64 / RATE;
    let mut args = strings(&["-hide_banner", "-loglevel", "error"]);
    if index > 0 {
        args.extend(strings(&["-ss", &format!("{start:.6}")]));
    }
    if index + 1 < plan.segments {
        args.extend(strings(&["-t", &format!("{length:.6}")]));
    }
    args.extend(strings(&["-i", &a.path, "-vn", "-sn", "-ac", "1"]));
    args.extend(strings(&[
        "-ar",
        &RATE.to_string(),
        "-f",
        "s16le",
        "pipe:1",
    ]));
    let size = plan.bucket_samples;
    let mut peaks = capture_with(ffmpeg, &args, cancel, move |out| read_peaks(out, size))?;
    peaks.resize(range.len(), 0.);
    Ok(peaks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peaks_span_chunk_boundaries_and_keep_the_loudest_sample() {
        let samples: Vec<i16> = vec![100, -3000, 5, 20000, -32768, 0, 7];
        let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        // A reader that returns one byte at a time splits every sample.
        struct Trickle(Vec<u8>, usize);
        impl Read for Trickle {
            fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
                if self.1 >= self.0.len() {
                    return Ok(0);
                }
                buf[0] = self.0[self.1];
                self.1 += 1;
                Ok(1)
            }
        }
        let peaks = read_peaks(Trickle(bytes, 0), 3).unwrap();
        assert_eq!(peaks, vec![0.092, 1., 0.]);
    }

    #[test]
    fn segments_tile_every_bucket_once() {
        for duration in [0.5, 5., 59., 61., 905.9, 7200.] {
            let plan = plan(duration);
            assert!(plan.buckets >= 1 && plan.segments >= 1);
            let mut next = 0;
            for segment in 0..plan.segments {
                let range = segment_buckets(plan, segment);
                assert_eq!(range.start, next);
                next = range.end;
            }
            assert_eq!(next, plan.buckets, "{duration}");
        }
        assert_eq!(plan(905.9).segments, 16);
        assert_eq!(bucket_count(5.), 1800);
        assert_eq!(bucket_count(3600.), 6000);
    }
}
