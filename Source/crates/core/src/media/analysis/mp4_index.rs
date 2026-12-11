//! Reads where an MP4/MOV video track keeps its keyframes, so filmstrips can
//! read a few hundred keyframes instead of streaming the whole recording, and
//! how densely the audio is interleaved, which decides how waveforms read.
//! Only plain (non-fragmented) H.264 and HEVC tracks are supported; anything
//! else returns `None` and uses the regular FFmpeg path.
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

/// The movie header is held in memory; real recordings stay far below this.
const MAX_MOOV_BYTES: u64 = 64 * 1024 * 1024;
/// A single compressed keyframe larger than this is not a plausible picture.
pub(super) const MAX_SAMPLE_BYTES: u32 = 64 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Codec {
    H264,
    Hevc,
}
impl Codec {
    /// FFmpeg's raw elementary-stream demuxer name.
    pub(super) fn format(self) -> &'static str {
        match self {
            Codec::H264 => "h264",
            Codec::Hevc => "hevc",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Keyframe {
    /// Decode time in seconds from the start of the track.
    pub time: f64,
    pub offset: u64,
    pub size: u32,
}

#[derive(Debug, PartialEq)]
pub(super) struct KeyframeIndex {
    pub codec: Codec,
    /// Byte width of each NAL unit's length prefix inside samples.
    pub nal_length: usize,
    /// Parameter-set NAL units (VPS/SPS/PPS) that make each keyframe decodable alone.
    pub parameter_sets: Vec<Vec<u8>>,
    pub keyframes: Vec<Keyframe>,
}

impl KeyframeIndex {
    /// The last keyframe at or before `seconds` (the first one before the track starts).
    pub(super) fn at(&self, seconds: f64) -> Keyframe {
        let after = self.keyframes.partition_point(|k| k.time <= seconds);
        self.keyframes[after.saturating_sub(1)]
    }

    /// Converts one length-prefixed sample into an Annex B access unit with
    /// its parameter sets in front, so it decodes without any other sample.
    pub(super) fn annex_b(&self, sample: &[u8]) -> Option<Vec<u8>> {
        const START: [u8; 4] = [0, 0, 0, 1];
        let mut out = Vec::with_capacity(sample.len() + 256);
        for set in &self.parameter_sets {
            out.extend_from_slice(&START);
            out.extend_from_slice(set);
        }
        let mut rest = sample;
        while !rest.is_empty() {
            let (prefix, body) = rest.split_at_checked(self.nal_length)?;
            let length = prefix.iter().fold(0usize, |n, b| n << 8 | *b as usize);
            let (nal, next) = body.split_at_checked(length)?;
            out.extend_from_slice(&START);
            out.extend_from_slice(nal);
            rest = next;
        }
        Some(out)
    }
}

/// What the movie header says about the file's layout.
#[derive(Debug, PartialEq)]
pub(super) struct Movie {
    /// Keyframes of the first H.264/HEVC video track.
    pub video: Option<KeyframeIndex>,
    /// Average bytes from one chunk of the first audio track to the next.
    pub audio_chunk_spacing: Option<u64>,
}

/// Reads the movie header of a plain (non-fragmented) MP4/MOV file.
pub(super) fn read_movie(path: &Path) -> Option<Movie> {
    let mut file = File::open(path).ok()?;
    let moov = find_moov(&mut file)?;
    let tracks: Vec<&[u8]> = children(&moov)
        .filter(|(kind, _)| kind == b"trak")
        .map(|(_, trak)| trak)
        .collect();
    let movie = Movie {
        video: tracks.iter().find_map(|trak| video_track(trak)),
        audio_chunk_spacing: tracks.iter().find_map(|trak| audio_chunk_spacing(trak)),
    };
    Some(movie)
}

/// Reads the keyframe index of the file's first H.264/HEVC video track.
#[cfg(test)]
pub(super) fn read(path: &Path) -> Option<KeyframeIndex> {
    read_movie(path)?.video
}

fn handler(mdia: &[u8]) -> Option<&[u8]> {
    child(mdia, b"hdlr")?.get(8..12)
}

fn audio_chunk_spacing(trak: &[u8]) -> Option<u64> {
    let mdia = child(trak, b"mdia")?;
    if handler(mdia)? != b"soun" {
        return None;
    }
    let stbl = path(mdia, &[b"minf", b"stbl"])?;
    let offsets = SampleTables::chunk_offsets(stbl)?;
    let last = offsets.count().checked_sub(1).filter(|n| *n > 0)?;
    let span = offsets.get(last)?.checked_sub(offsets.get(0)?)?;
    Some(span / last as u64)
}

fn find_moov(file: &mut File) -> Option<Vec<u8>> {
    let length = file.metadata().ok()?.len();
    let mut position = 0;
    while position + 8 <= length {
        file.seek(SeekFrom::Start(position)).ok()?;
        let mut header = [0u8; 16];
        file.read_exact(&mut header[..8]).ok()?;
        let mut size = u32::from_be_bytes(header[..4].try_into().ok()?) as u64;
        let mut header_size = 8;
        if size == 1 {
            file.read_exact(&mut header[8..]).ok()?;
            size = u64::from_be_bytes(header[8..].try_into().ok()?);
            header_size = 16;
        } else if size == 0 {
            size = length - position;
        }
        if size < header_size {
            return None;
        }
        match &header[4..8] {
            b"moov" => {
                let body = size - header_size;
                if body > MAX_MOOV_BYTES {
                    return None;
                }
                let mut moov = vec![0; body as usize];
                file.read_exact(&mut moov).ok()?;
                return Some(moov);
            }
            // Fragmented files keep their samples in movie fragments instead.
            b"moof" => return None,
            _ => position = position.checked_add(size)?,
        }
    }
    None
}

/// Child boxes of a container box's payload.
fn children(mut data: &[u8]) -> impl Iterator<Item = ([u8; 4], &[u8])> {
    std::iter::from_fn(move || {
        if data.len() < 8 {
            return None;
        }
        let mut size = u32::from_be_bytes(data[..4].try_into().ok()?) as usize;
        let kind: [u8; 4] = data[4..8].try_into().ok()?;
        let mut header = 8;
        if size == 1 {
            size = usize::try_from(u64::from_be_bytes(data.get(8..16)?.try_into().ok()?)).ok()?;
            header = 16;
        } else if size == 0 {
            size = data.len();
        }
        if size < header || size > data.len() {
            return None;
        }
        let body = &data[header..size];
        data = &data[size..];
        Some((kind, body))
    })
}

fn child<'a>(data: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    children(data)
        .find(|(k, _)| k == kind)
        .map(|(_, body)| body)
}

fn path<'a>(data: &'a [u8], kinds: &[&[u8; 4]]) -> Option<&'a [u8]> {
    kinds
        .iter()
        .try_fold(data, |box_data, kind| child(box_data, kind))
}

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(data.get(at..at + 2)?.try_into().ok()?))
}
fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}
fn u64_at(data: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?))
}

/// The entries of a full box table: (entry count, entries after the header).
fn table(data: &[u8]) -> Option<(usize, &[u8])> {
    Some((u32_at(data, 4)? as usize, data.get(8..)?))
}

fn video_track(trak: &[u8]) -> Option<KeyframeIndex> {
    let mdia = child(trak, b"mdia")?;
    if handler(mdia)? != b"vide" {
        return None;
    }
    let mdhd = child(mdia, b"mdhd")?;
    let timescale = if mdhd.first()? == &1 {
        u32_at(mdhd, 20)?
    } else {
        u32_at(mdhd, 12)?
    };
    if timescale == 0 {
        return None;
    }
    let stbl = path(mdia, &[b"minf", b"stbl"])?;
    let (codec, nal_length, parameter_sets) = sample_description(child(stbl, b"stsd")?)?;
    let tables = SampleTables::read(stbl)?;
    let keyframes = tables.keyframes(timescale)?;
    (!keyframes.is_empty()).then_some(KeyframeIndex {
        codec,
        nal_length,
        parameter_sets,
        keyframes,
    })
}

/// Codec, NAL length width and parameter sets from the first sample entry.
fn sample_description(stsd: &[u8]) -> Option<(Codec, usize, Vec<Vec<u8>>)> {
    let (entry_kind, entry) = children(stsd.get(8..)?).next()?;
    // A visual sample entry has 78 bytes of fixed fields before its child boxes.
    let boxes = entry.get(78..)?;
    match &entry_kind {
        b"avc1" | b"avc3" => avc_config(child(boxes, b"avcC")?).map(|(n, s)| (Codec::H264, n, s)),
        b"hvc1" | b"hev1" => hevc_config(child(boxes, b"hvcC")?).map(|(n, s)| (Codec::Hevc, n, s)),
        _ => None,
    }
}

fn avc_config(c: &[u8]) -> Option<(usize, Vec<Vec<u8>>)> {
    let nal_length = (c.get(4)? & 3) as usize + 1;
    let mut sets = vec![];
    let mut at = 5;
    for count_mask in [0x1f, 0xff] {
        let count = c.get(at)? & count_mask;
        at += 1;
        for _ in 0..count {
            let length = u16_at(c, at)? as usize;
            sets.push(c.get(at + 2..at + 2 + length)?.to_vec());
            at += 2 + length;
        }
    }
    Some((nal_length, sets))
}

fn hevc_config(c: &[u8]) -> Option<(usize, Vec<Vec<u8>>)> {
    let nal_length = (c.get(21)? & 3) as usize + 1;
    let mut sets = vec![];
    let mut at = 23;
    for _ in 0..*c.get(22)? {
        let count = u16_at(c, at + 1)?;
        at += 3;
        for _ in 0..count {
            let length = u16_at(c, at)? as usize;
            sets.push(c.get(at + 2..at + 2 + length)?.to_vec());
            at += 2 + length;
        }
    }
    Some((nal_length, sets))
}

struct SampleTables<'a> {
    stts: &'a [u8],
    stss: &'a [u8],
    stsc: &'a [u8],
    sizes: SampleSizes<'a>,
    chunk_offsets: ChunkOffsets<'a>,
}

enum SampleSizes<'a> {
    Fixed(u32, usize),
    Table(&'a [u8], usize),
    Compact(&'a [u8], u8, usize),
}
impl SampleSizes<'_> {
    fn count(&self) -> usize {
        match *self {
            SampleSizes::Fixed(_, n) | SampleSizes::Table(_, n) | SampleSizes::Compact(_, _, n) => {
                n
            }
        }
    }
    fn get(&self, index: usize) -> Option<u32> {
        match *self {
            SampleSizes::Fixed(size, _) => Some(size),
            SampleSizes::Table(data, _) => u32_at(data, index * 4),
            SampleSizes::Compact(data, 16, _) => u16_at(data, index * 2).map(u32::from),
            SampleSizes::Compact(data, 8, _) => data.get(index).map(|b| u32::from(*b)),
            SampleSizes::Compact(data, _, _) => {
                let byte = *data.get(index / 2)?;
                Some(u32::from(if index % 2 == 0 {
                    byte >> 4
                } else {
                    byte & 15
                }))
            }
        }
    }
}

enum ChunkOffsets<'a> {
    Narrow(&'a [u8], usize),
    Wide(&'a [u8], usize),
}
impl ChunkOffsets<'_> {
    fn count(&self) -> usize {
        match *self {
            ChunkOffsets::Narrow(_, n) | ChunkOffsets::Wide(_, n) => n,
        }
    }
    fn get(&self, index: usize) -> Option<u64> {
        match *self {
            ChunkOffsets::Narrow(data, _) => u32_at(data, index * 4).map(u64::from),
            ChunkOffsets::Wide(data, _) => u64_at(data, index * 8),
        }
    }
}

impl<'a> SampleTables<'a> {
    fn read(stbl: &'a [u8]) -> Option<Self> {
        let sizes = if let Some(stsz) = child(stbl, b"stsz") {
            let (fixed, count) = (u32_at(stsz, 4)?, u32_at(stsz, 8)? as usize);
            if fixed == 0 {
                SampleSizes::Table(stsz.get(12..)?, count)
            } else {
                SampleSizes::Fixed(fixed, count)
            }
        } else {
            let stz2 = child(stbl, b"stz2")?;
            let field = *stz2.get(7)?;
            if ![4, 8, 16].contains(&field) {
                return None;
            }
            SampleSizes::Compact(stz2.get(12..)?, field, u32_at(stz2, 8)? as usize)
        };
        let chunk_offsets = Self::chunk_offsets(stbl)?;
        Some(Self {
            stts: child(stbl, b"stts")?,
            // Without a sync-sample table every sample is a keyframe; that is
            // rare for camera footage and too costly to sample here.
            stss: child(stbl, b"stss")?,
            stsc: child(stbl, b"stsc")?,
            sizes,
            chunk_offsets,
        })
    }

    fn chunk_offsets(stbl: &'a [u8]) -> Option<ChunkOffsets<'a>> {
        Some(if let Some(stco) = child(stbl, b"stco") {
            let (count, data) = table(stco)?;
            ChunkOffsets::Narrow(data, count)
        } else {
            let (count, data) = table(child(stbl, b"co64")?)?;
            ChunkOffsets::Wide(data, count)
        })
    }

    /// Each chunk's file offset and sample count, expanded from the `stsc` runs.
    fn chunks(&self) -> Option<Vec<(u64, usize)>> {
        let (runs, stsc) = table(self.stsc)?;
        let mut chunks = Vec::with_capacity(self.chunk_offsets.count());
        for run in 0..runs {
            let first_chunk = u32_at(stsc, run * 12)? as usize;
            let per_chunk = u32_at(stsc, run * 12 + 4)? as usize;
            let last_chunk = if run + 1 < runs {
                u32_at(stsc, (run + 1) * 12)? as usize
            } else {
                self.chunk_offsets.count() + 1
            };
            for chunk in first_chunk..last_chunk {
                chunks.push((self.chunk_offsets.get(chunk.checked_sub(1)?)?, per_chunk));
            }
        }
        Some(chunks)
    }

    /// Walks every sample once, keeping position, size and time of keyframes.
    fn keyframes(&self, timescale: u32) -> Option<Vec<Keyframe>> {
        let (sync_count, sync) = table(self.stss)?;
        let (stts_count, stts) = table(self.stts)?;
        let mut next_sync = (0..sync_count)
            .filter_map(|i| u32_at(sync, i * 4))
            .peekable();
        let mut deltas = (0..stts_count).flat_map(|i| {
            let count = u32_at(stts, i * 8).unwrap_or(0);
            let delta = u32_at(stts, i * 8 + 4).unwrap_or(0);
            std::iter::repeat_n(delta, count as usize)
        });
        let mut keyframes = Vec::with_capacity(sync_count);
        let (mut sample, mut decode_time) = (0usize, 0u64);
        for (mut offset, samples) in self.chunks()? {
            for _ in 0..samples {
                if sample >= self.sizes.count() {
                    return Some(keyframes);
                }
                let size = self.sizes.get(sample)?;
                if next_sync.next_if_eq(&(sample as u32 + 1)).is_some() {
                    if size > MAX_SAMPLE_BYTES {
                        return None;
                    }
                    let time = decode_time as f64 / timescale as f64;
                    keyframes.push(Keyframe { time, offset, size });
                }
                offset += u64::from(size);
                decode_time += u64::from(deltas.next().unwrap_or(0));
                sample += 1;
            }
        }
        Some(keyframes)
    }
}

#[cfg(test)]
#[path = "mp4_index_tests.rs"]
mod tests;
