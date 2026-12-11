//! Reads the 16-bit PCM WAV written for speech analysis and writes parts of it.

use std::{fs, path::Path};

/// Uncompressed 16-bit PCM audio.
pub(super) struct Wav {
    rate: u32,
    channels: u16,
    data: Vec<u8>,
}

impl Wav {
    pub fn read(path: &Path) -> Result<Self, String> {
        let bytes = fs::read(path).map_err(|e| e.to_string())?;
        Self::parse(&bytes).ok_or_else(|| "The speech audio could not be read.".into())
    }

    fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.get(0..4)? != b"RIFF" || bytes.get(8..12)? != b"WAVE" {
            return None;
        }
        let mut format = None;
        let mut position = 12;
        while position + 8 <= bytes.len() {
            let id = &bytes[position..position + 4];
            let size =
                u32::from_le_bytes(bytes[position + 4..position + 8].try_into().ok()?) as usize;
            let body = position + 8;
            let end = body.checked_add(size)?.min(bytes.len());
            match id {
                b"fmt " => format = Some(Format::parse(bytes.get(body..end)?)?),
                b"data" => {
                    let format = format?;
                    return Some(Self {
                        rate: format.rate,
                        channels: format.channels,
                        data: bytes[body..end].to_vec(),
                    });
                }
                _ => {}
            }
            position = end + (size & 1);
        }
        None
    }

    pub fn duration(&self) -> f64 {
        self.data.len() as f64 / self.frame_bytes() as f64 / self.rate as f64
    }

    fn frame_bytes(&self) -> usize {
        2 * self.channels as usize
    }

    /// Writes the audio between `start` and `end` seconds to a new WAV file.
    pub fn write_part(&self, path: &Path, start: f64, end: f64) -> Result<(), String> {
        fs::write(path, self.part(start, end)).map_err(|e| e.to_string())
    }

    fn part(&self, start: f64, end: f64) -> Vec<u8> {
        let frames = self.data.len() / self.frame_bytes();
        let frame =
            |seconds: f64| ((seconds.max(0.) * self.rate as f64).round() as usize).min(frames);
        let (first, last) = (frame(start), frame(end).max(frame(start)));
        let data = &self.data[first * self.frame_bytes()..last * self.frame_bytes()];
        let mut file = Vec::with_capacity(44 + data.len());
        file.extend_from_slice(b"RIFF");
        file.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
        file.extend_from_slice(b"WAVEfmt ");
        file.extend_from_slice(&16u32.to_le_bytes());
        file.extend_from_slice(&1u16.to_le_bytes());
        file.extend_from_slice(&self.channels.to_le_bytes());
        file.extend_from_slice(&self.rate.to_le_bytes());
        file.extend_from_slice(&(self.rate * self.frame_bytes() as u32).to_le_bytes());
        file.extend_from_slice(&(self.frame_bytes() as u16).to_le_bytes());
        file.extend_from_slice(&16u16.to_le_bytes());
        file.extend_from_slice(b"data");
        file.extend_from_slice(&(data.len() as u32).to_le_bytes());
        file.extend_from_slice(data);
        file
    }
}

#[derive(Clone, Copy)]
struct Format {
    rate: u32,
    channels: u16,
}

impl Format {
    fn parse(body: &[u8]) -> Option<Self> {
        let tag = u16::from_le_bytes(body.get(0..2)?.try_into().ok()?);
        let channels = u16::from_le_bytes(body.get(2..4)?.try_into().ok()?);
        let rate = u32::from_le_bytes(body.get(4..8)?.try_into().ok()?);
        let bits = u16::from_le_bytes(body.get(14..16)?.try_into().ok()?);
        (tag == 1 && bits == 16 && channels > 0 && rate > 0).then_some(Self { rate, channels })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(rate: u32, samples: &[i16]) -> Wav {
        Wav {
            rate,
            channels: 1,
            data: samples.iter().flat_map(|s| s.to_le_bytes()).collect(),
        }
    }

    #[test]
    fn a_part_round_trips_with_the_right_samples() {
        let wav = sample(10, &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        let part = Wav::parse(&wav.part(0.2, 0.5)).unwrap();
        assert_eq!(part.rate, 10);
        assert_eq!(
            part.data,
            [2i16, 3, 4]
                .iter()
                .flat_map(|s| s.to_le_bytes())
                .collect::<Vec<_>>()
        );
        assert!((part.duration() - 0.3).abs() < 1e-9);
    }

    #[test]
    fn parts_outside_the_audio_are_clamped() {
        let wav = sample(10, &[1, 2, 3]);
        assert_eq!(Wav::parse(&wav.part(-1., 9.)).unwrap().data.len(), 6);
        assert!(Wav::parse(&wav.part(5., 9.)).unwrap().data.is_empty());
    }

    #[test]
    fn extra_chunks_before_the_audio_are_skipped() {
        let wav = Wav::parse(&wav_with_list_chunk()).unwrap();
        assert_eq!(wav.data, vec![7, 0, 8, 0]);
    }

    fn wav_with_list_chunk() -> Vec<u8> {
        let simple = sample(16000, &[7, 8]).part(0., 1.);
        let mut file = simple[..36].to_vec();
        file.extend_from_slice(b"LIST");
        file.extend_from_slice(&3u32.to_le_bytes());
        file.extend_from_slice(&[1, 2, 3, 0]);
        file.extend_from_slice(&simple[36..]);
        file
    }
}
