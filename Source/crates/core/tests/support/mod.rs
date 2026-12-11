//! Small export fixtures shared by media integration tests.
#![allow(dead_code)]
use cutline_core::{media, render, Clip, MediaAsset, Project, Properties, Track};
use std::{
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc},
};

pub const SIZE: u32 = 64;

pub struct Fixture {
    pub dir: PathBuf,
    pub ffmpeg: PathBuf,
    pub cancel: media::Cancel,
}
impl Fixture {
    pub fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("shrapwill-{prefix}-{}", cutline_core::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Self {
            dir,
            ffmpeg: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../App/ffmpeg.exe"),
            cancel: Arc::new(AtomicBool::new(false)),
        }
    }
    pub fn run(&self, args: &[&str], output: &Path) {
        let mut args = media::strings(args);
        args.push(output.to_string_lossy().into_owned());
        media::capture(&self.ffmpeg, &args, &self.cancel, 1024).unwrap();
    }
    pub fn probe(&self, path: &Path) -> MediaAsset {
        let ffprobe = self.ffmpeg.with_file_name("ffprobe.exe");
        media::probe(&ffprobe, path, &self.cancel).unwrap()
    }
    /// A solid red still used as the lowest track.
    pub fn background(&self) -> PathBuf {
        let path = self.dir.join("background.png");
        self.run(
            &[
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=red:s=64x64",
                "-frames:v",
                "1",
            ],
            &path,
        );
        path
    }
    /// Exports `project` at the fixture size and returns RGB frames at `seconds`.
    pub fn export_frames(&self, project: &Project, name: &str, seconds: &[f64]) -> Vec<Vec<u8>> {
        let settings = media::ExportSettings {
            width: SIZE,
            height: SIZE,
            quality: "high".into(),
            encoder: "software".into(),
            ..Default::default()
        };
        let destination = self.dir.join(format!("{name}.mp4"));
        render::export(
            &self.ffmpeg,
            project,
            &settings,
            &destination,
            &self.dir,
            &self.cancel,
            &|_| {},
        )
        .unwrap();
        seconds
            .iter()
            .map(|s| self.frame(&destination, *s))
            .collect()
    }
    pub fn frame(&self, video: &Path, seconds: f64) -> Vec<u8> {
        let args = media::strings(&[
            "-v",
            "error",
            "-ss",
            &seconds.to_string(),
            "-i",
            &video.to_string_lossy(),
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ]);
        let limit = (SIZE * SIZE * 3) as usize;
        media::capture(&self.ffmpeg, &args, &self.cancel, limit).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

pub fn clip(media_id: &str, duration: i64) -> Clip {
    Clip {
        id: cutline_core::id(),
        media_id: Some(media_id.into()),
        name: "Clip".into(),
        start: 0,
        duration,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props: Properties::default(),
        title: None,
        transition: None,
    }
}

/// A project with `background` on the lowest video track and `top` above it.
pub fn layered(background: (MediaAsset, Clip), top: (MediaAsset, Clip)) -> Project {
    let mut project = Project {
        width: SIZE,
        height: SIZE,
        ..Default::default()
    };
    project.tracks[0].clips = vec![background.1];
    project.tracks.insert(
        0,
        Track {
            text_default: None,
            id: cutline_core::id(),
            name: "Video 2".into(),
            kind: "video".into(),
            locked: false,
            muted: false,
            visible: true,
            clips: vec![top.1],
        },
    );
    project.assets = vec![background.0, top.0];
    project
}

pub fn pixel(frame: &[u8], x: u32, y: u32) -> [u8; 3] {
    let i = ((y * SIZE + x) * 3) as usize;
    [frame[i], frame[i + 1], frame[i + 2]]
}
pub fn is_red([r, g, b]: [u8; 3]) -> bool {
    r > 200 && g < 50 && b < 50
}

pub fn decode(f: &Fixture, file: &Path, output: &[&str]) -> Vec<u8> {
    let path = file.to_string_lossy();
    let args = media::strings(&[&["-v", "error", "-i", &*path], output].concat());
    media::capture(&f.ffmpeg, &args, &f.cancel, 64 * 1024 * 1024).unwrap()
}

/// The sound of `file`, 48,000 samples a second.
pub fn mono(f: &Fixture, file: &Path) -> Vec<i16> {
    let output = ["-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1"];
    let bytes = decode(f, file, &output);
    let samples = bytes.chunks_exact(2);
    samples.map(|b| i16::from_le_bytes([b[0], b[1]])).collect()
}

/// Where `part` fits `whole` best, in samples from `at`, and how well (1 is identical).
pub fn offset(whole: &[i16], part: &[i16], at: usize) -> (i64, f64) {
    const REACH: usize = 60;
    let energy = |x: &[i16]| x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>();
    (0..=2 * REACH)
        .map(|shift| {
            let from = at + shift - REACH;
            let there = &whole[from..from + part.len()];
            let pairs = there.iter().zip(part);
            let dot: f64 = pairs.map(|(a, b)| f64::from(*a) * f64::from(*b)).sum();
            let score = dot / (energy(there) * energy(part)).sqrt().max(1.);
            (shift as i64 - REACH as i64, score)
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .unwrap()
}
