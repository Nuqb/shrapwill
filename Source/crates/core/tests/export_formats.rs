//! Exports to every container, codec, audio format and still format the export dialog offers.
mod support;
use cutline_core::{media, render, Clip, Project};
use std::path::{Path, PathBuf};
use support::{clip, Fixture, SIZE};

/// Two seconds of a red picture over a 440 Hz tone.
fn project(f: &Fixture) -> Project {
    let mut project = Project {
        width: SIZE,
        height: SIZE,
        ..Default::default()
    };
    let picture = f.probe(&f.background());
    let tone_path = f.dir.join("tone.wav");
    f.run(
        &[
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000:duration=3",
        ],
        &tone_path,
    );
    let tone = f.probe(&tone_path);
    let frames = project.fps.frames(2.);
    let place = |project: &mut Project, kind: &str, clip: Clip| {
        let track = project.tracks.iter_mut().find(|t| t.kind == kind).unwrap();
        track.clips.push(clip);
    };
    place(&mut project, "video", clip(&picture.id, frames));
    let mut sound = clip(&tone.id, frames);
    sound.audio_enabled = true;
    place(&mut project, "audio", sound);
    project.assets.extend([picture, tone]);
    project
}

fn export(
    f: &Fixture,
    project: &Project,
    settings: &media::ExportSettings,
    frames: [i64; 2],
) -> PathBuf {
    let destination = f
        .dir
        .join(format!("export-{}.{}", cutline_core::id(), settings.format));
    render::export_frames(
        &f.ffmpeg,
        project,
        settings,
        render::ExportOutput {
            destination: &destination,
            frames: frames[0]..frames[1],
        },
        &f.dir,
        &f.cancel,
        &|_| {},
    )
    .unwrap();
    destination
}

/// `codec_type,codec_name,codec_tag_string` for every stream, in order.
fn streams(f: &Fixture, path: &Path) -> Vec<String> {
    let ffprobe = f.ffmpeg.with_file_name("ffprobe.exe");
    let args = media::strings(&[
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,codec_tag_string",
        "-of",
        "csv=p=0",
        &path.to_string_lossy(),
    ]);
    let output = media::capture(&ffprobe, &args, &f.cancel, 65536).unwrap();
    String::from_utf8_lossy(&output)
        .lines()
        .map(|line| line.trim().to_string())
        .filter(|line| !line.is_empty())
        .collect()
}

fn settings(format: &str, codec: &str) -> media::ExportSettings {
    media::ExportSettings {
        width: SIZE,
        height: SIZE,
        quality: "draft".into(),
        format: format.into(),
        codec: codec.into(),
        ..Default::default()
    }
}

fn is_red(pixel: &[u8]) -> bool {
    pixel[0] > 220 && pixel[1] < 40 && pixel[2] < 40
}

#[test]
fn video_containers_hold_the_chosen_codec_and_matching_audio() {
    let f = Fixture::new("export-video-formats");
    let project = project(&f);
    let end = project.duration();
    for (format, codec, expected) in [
        ("mp4", "h264", ["h264,video,avc1", "aac,audio,mp4a"]),
        ("mov", "hevc", ["hevc,video,hvc1", "aac,audio,mp4a"]),
        (
            "mkv",
            "vp9",
            ["vp9,video,[0][0][0][0]", "aac,audio,[0][0][0][0]"],
        ),
        (
            "webm",
            "vp9",
            ["vp9,video,[0][0][0][0]", "opus,audio,[0][0][0][0]"],
        ),
    ] {
        let video = export(&f, &project, &settings(format, codec), [0, end]);
        assert_eq!(streams(&f, &video), expected, "{format} with {codec}");
        assert!(is_red(&f.frame(&video, 1.)), "{format} picture");
    }
}

#[test]
fn audio_formats_contain_only_the_mix() {
    let f = Fixture::new("export-audio-formats");
    let project = project(&f);
    let end = project.duration();
    for (format, expected) in [
        ("mp3", "mp3,audio,[0][0][0][0]"),
        ("wav", "pcm_s16le,audio,[1][0][0][0]"),
        ("m4a", "aac,audio,mp4a"),
        ("flac", "flac,audio,[0][0][0][0]"),
    ] {
        let audio = export(&f, &project, &settings(format, "h264"), [0, end]);
        assert_eq!(streams(&f, &audio), [expected], "{format}");
        let asset = f.probe(&audio);
        assert!(
            (asset.duration - 2.).abs() < 0.1,
            "{format} lasts {}",
            asset.duration
        );
    }
}

#[test]
fn stills_write_one_full_size_frame() {
    let f = Fixture::new("export-still-formats");
    let project = project(&f);
    for (format, codec) in [("png", "png"), ("jpg", "mjpeg")] {
        let still = export(&f, &project, &settings(format, "h264"), [30, 31]);
        let found = streams(&f, &still);
        assert_eq!(found.len(), 1, "{format}: {found:?}");
        assert!(
            found[0].starts_with(&format!("{codec},video")),
            "{format}: {found:?}"
        );
        let asset = f.probe(&still);
        assert_eq!((asset.width, asset.height), (SIZE, SIZE));
        assert!(is_red(&f.frame(&still, 0.)), "{format} picture");
    }
}
