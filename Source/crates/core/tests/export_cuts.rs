//! Many short cuts share encoder commands: every frame and every sound must stay in place.
mod support;
use cutline_core::{media, render, Edit, Editor, FrameRate, MediaAsset, Project};
use support::{clip, decode, mono, offset, Fixture, SIZE};

const CUT: i64 = 5;
const CUTS: i64 = 30;

/// Alternating red and blue shots; a tone plays under the red ones only.
fn project(f: &Fixture) -> Project {
    let mut project = Project {
        width: SIZE,
        height: SIZE,
        fps: FrameRate {
            num: 30000,
            den: 1001,
        },
        ..Default::default()
    };
    let [red, blue] = ["red", "blue"].map(|color| {
        let file = f.dir.join(format!("{color}.mp4"));
        let source = format!("color=c={color}:s={SIZE}x{SIZE}:r=30000/1001:d=3");
        let quiet = ["-v", "error", "-y", "-f", "lavfi", "-i"];
        let encode = ["-c:v", "libx264", "-pix_fmt", "yuv420p"];
        f.run(
            &[&quiet[..], &[source.as_str()], &encode[..]].concat(),
            &file,
        );
        f.probe(&file)
    });
    let tone = f.dir.join("tone.wav");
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
        &tone,
    );
    let tone = f.probe(&tone);
    let place = |project: &mut Project, kind: &str, id: &str, at: i64| {
        let mut item = clip(id, CUT);
        item.start = at * CUT;
        item.audio_enabled = kind == "audio";
        let track = project.tracks.iter_mut().find(|t| t.kind == kind).unwrap();
        track.clips.push(item);
    };
    for at in 0..CUTS {
        let shot = if at % 2 == 0 { &red } else { &blue };
        place(&mut project, "video", &shot.id, at);
        if at % 2 == 0 {
            place(&mut project, "audio", &tone.id, at);
        }
    }
    project.assets.extend([red, blue, tone]);
    project
}

fn export(
    f: &Fixture,
    project: &Project,
    settings: &media::ExportSettings,
    file: &std::path::Path,
) {
    render::export(
        &f.ffmpeg,
        project,
        settings,
        file,
        &f.dir,
        &f.cancel,
        &|_| {},
    )
    .unwrap();
}

#[test]
fn short_cuts_keep_every_frame_and_sound_in_place() {
    let f = Fixture::new("export-cuts");
    let project = project(&f);
    let file = f.dir.join("cuts.mkv");
    let settings = media::ExportSettings {
        width: SIZE,
        height: SIZE,
        quality: "high".into(),
        format: "mkv".into(),
        ..Default::default()
    };
    export(&f, &project, &settings, &file);

    let pixel = [
        "-vf",
        "format=rgb24,crop=1:1",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
    ];
    let frames = decode(&f, &file, &[&pixel[..], &["pipe:1"]].concat());
    assert_eq!(frames.len() as i64, CUT * CUTS * 3, "frame count");
    for (frame, rgb) in frames.chunks_exact(3).enumerate() {
        let red = (frame as i64 / CUT) % 2 == 0;
        let seen = rgb[0] > 128 && rgb[2] < 128;
        let other = rgb[2] > 128 && rgb[0] < 128;
        assert!(if red { seen } else { other }, "frame {frame}: {rgb:?}");
    }

    let samples = mono(&f, &file);
    let cut = project.fps.seconds(CUT) * 48000.;
    for at in 0..CUTS {
        // The middle half of each cut, clear of codec smearing at its edges.
        let from = ((at as f64 + 0.25) * cut) as usize;
        let part = &samples[from..from + (cut / 2.) as usize];
        let loudest = part.iter().map(|s| s.unsigned_abs()).max().unwrap();
        assert_eq!(loudest > 1500, at % 2 == 0, "cut {at}: loudest {loudest}");
    }
}

const SHOT: i64 = 8; // Eight frames end between two milliseconds at both rates below.
const SHOTS: i64 = 12;

/// Short shots of `still` with effects on some of them, while `sound` keeps playing.
fn sound_under_effects(still: &MediaAsset, sound: &MediaAsset, fps: FrameRate) -> Project {
    let mut project = Project {
        width: SIZE,
        height: SIZE,
        fps,
        ..Default::default()
    };
    for at in 0..SHOTS {
        let mut shot = clip(&still.id, SHOT);
        shot.start = at * SHOT;
        if at % 3 != 0 {
            shot.props.original_effect = "shrapwill_letterbox".into();
        }
        project.tracks[0].clips.push(shot);
    }
    let mut playing = clip(&sound.id, SHOT * SHOTS);
    playing.audio_enabled = true;
    let track = project.tracks.iter_mut().find(|t| t.kind == "audio");
    track.unwrap().clips.push(playing);
    project.assets = vec![still.clone(), sound.clone()];
    let mut editor = Editor::new(project);
    let layer = Edit::AddEffectLayer {
        effect: "shrapwill_letterbox".into(),
        name: "Letterbox Bars".into(),
        track_id: String::new(),
        start: SHOT * 3,
    };
    editor.apply(layer).unwrap();
    let mut project = editor.project;
    project.tracks[0].clips[0].duration = SHOT * 5;
    project
}

/// Effects are rendered to files whose frame times are rounded to milliseconds, and some
/// sounds cannot be read exactly from the middle. Sound that keeps playing must not gain or
/// lose a single sample wherever the export is cut.
#[test]
fn sound_stays_exact_across_short_effects() {
    let f = Fixture::new("export-sound");
    let still = f.probe(&f.background());
    let noise = "anoisesrc=color=pink:amplitude=0.4:seed=7:sample_rate=48000:duration=4";
    let sounds = [
        ("noise.wav", "pcm_s16le"),
        ("speed.mkv", "pcm_s16le"),
        ("recording.mkv", "aac"),
        ("music.mp3", "libmp3lame"),
        ("recording.webm", "libopus"),
    ];
    for (name, codec) in sounds {
        let path = f.dir.join(name);
        let make = ["-v", "error", "-f", "lavfi", "-i", noise, "-c:a", codec];
        f.run(&make, &path);
        let sound = f.probe(&path);
        let original = mono(&f, &path);
        for [num, den] in [[60, 1], [30000, 1001]] {
            let project = sound_under_effects(&still, &sound, FrameRate { num, den });
            let file = f.dir.join(format!("{name}-{num}.mkv"));
            let settings = media::ExportSettings {
                width: SIZE,
                height: SIZE,
                format: "mkv".into(),
                ..Default::default()
            };
            export(&f, &project, &settings, &file);
            let heard = mono(&f, &file);
            let end = (project.fps.seconds(SHOT * SHOTS) * 48000.) as usize;
            for at in (1200..end - 2400).step_by(1200) {
                let (shift, score) = offset(&original, &heard[at..at + 1200], at);
                assert!(
                    shift == 0 && score > 0.9,
                    "{name} at {num}/{den}: sample {at} is off by {shift}, match {score:.3}"
                );
            }
        }
    }
}
