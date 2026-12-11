use super::{audio, RenderClip, RenderPlan};
use crate::{media, Clip, Project};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

pub struct CaptionAudio {
    pub plan: RenderPlan,
}

impl CaptionAudio {
    pub fn new(project: &Project, selected: &[String]) -> Result<Self, String> {
        let selected_links: Vec<_> = project
            .tracks
            .iter()
            .flat_map(|track| &track.clips)
            .filter(|clip| selected.contains(&clip.id))
            .filter_map(|clip| clip.link.as_deref())
            .collect();
        let mut clips = Vec::new();
        let mut end = 0;
        for track in project.tracks.iter().rev().filter(|track| !track.muted) {
            for clip in &track.clips {
                let include = selected.is_empty()
                    || selected.contains(&clip.id)
                    || clip
                        .link
                        .as_deref()
                        .is_some_and(|id| selected_links.contains(&id));
                if !include || !clip.audio_enabled {
                    continue;
                }
                let Some(asset) = project
                    .assets
                    .iter()
                    .find(|asset| Some(&asset.id) == clip.media_id.as_ref() && asset.has_audio)
                else {
                    continue;
                };
                if asset.missing {
                    return Err(format!("Relink {} before generating captions.", asset.name));
                }
                end = end.max(clip.start + clip.duration);
                clips.push(RenderClip {
                    clip: audio_clip(clip),
                    track_id: track.id.clone(),
                    kind: "audio".into(),
                    source: asset.path.clone(),
                    width: 0,
                    height: 0,
                    audible: true,
                    preview_ready: false,
                });
            }
        }
        clips.sort_by(|a, b| {
            a.clip
                .start
                .cmp(&b.clip.start)
                .then(a.clip.id.cmp(&b.clip.id))
        });
        let plan = RenderPlan {
            width: 0,
            height: 0,
            fps: project.fps.clone(),
            duration: end,
            clips,
            playback_index: None,
        };
        Ok(Self { plan })
    }

    pub fn prepare(
        &self,
        ffmpeg: &Path,
        cache: &Path,
        cancel: &media::Cancel,
    ) -> Result<HashMap<String, PathBuf>, String> {
        audio::prepare(&audio::Preparation {
            ffmpeg,
            plan: &self.plan,
            cache,
            cancel,
            frames: &(0..self.plan.duration),
            joined: false,
        })
    }

    pub fn write_window(&self, window: AudioWindow<'_>) -> Result<(), String> {
        let duration = self.plan.fps.seconds(window.end - window.start);
        let args = self.window_args(&window, duration)?;
        media::capture(window.ffmpeg, &args, window.cancel, 1024).map(|_| ())
    }

    fn window_args(&self, window: &AudioWindow<'_>, duration: f64) -> Result<Vec<String>, String> {
        let mut args = media::strings(&[
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-filter_complex_threads",
            "2",
        ]);
        let mut filters = vec![format!(
            "anullsrc=r=48000:cl=stereo,atrim=duration={duration}[silence]"
        )];
        let mut labels = vec!["[silence]".to_string()];
        let active = self.plan.clips.iter().filter(|entry| {
            entry.clip.start < window.end && entry.clip.start + entry.clip.duration > window.start
        });
        for (index, entry) in active.enumerate() {
            let label = format!("[sound{index}]");
            filters.push(self.window_input(window, entry, index, &mut args) + &label);
            labels.push(label);
        }
        filters.push(format!("{}amix=inputs={}:duration=first:normalize=0,alimiter=limit=0.98:latency=1,atrim=duration={duration}[out]", labels.join(""), labels.len()));
        let script = window.output.with_extension("filters");
        std::fs::write(&script, filters.join(";\n")).map_err(|e| e.to_string())?;
        args.extend(media::strings(&[
            "-filter_complex_script",
            &script.to_string_lossy(),
            "-map",
            "[out]",
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            &window.output.to_string_lossy(),
        ]));
        Ok(args)
    }

    fn window_input(
        &self,
        window: &AudioWindow<'_>,
        entry: &RenderClip,
        index: usize,
        args: &mut Vec<String>,
    ) -> String {
        let start = window.start.max(entry.clip.start);
        let end = window.end.min(entry.clip.start + entry.clip.duration);
        let duration = self.plan.fps.seconds(end - start);
        let (source, offset) = match window.processed.get(&entry.clip.id) {
            Some(path) => (
                path.to_string_lossy(),
                self.plan.fps.seconds(start - entry.clip.start),
            ),
            None => (
                entry.source.as_str().into(),
                entry.clip.source_in + self.plan.fps.seconds(start - entry.clip.start),
            ),
        };
        args.extend(media::strings(&[
            "-threads",
            "2",
            "-ss",
            &offset.to_string(),
            "-t",
            &duration.to_string(),
            "-i",
            &source,
        ]));
        let mut chain = audio::chain(
            &self.plan,
            entry,
            audio::Input {
                audio_index: index,
                trim: String::new(),
                start,
                samples: (duration * 48_000.).round() as i64,
            },
        );
        let delay = (self.plan.fps.seconds(start - window.start) * 48_000.).round() as u64;
        chain.push_str(&format!(
            ",aformat=channel_layouts=stereo,adelay={delay}S:all=1"
        ));
        chain
    }
}

pub struct AudioWindow<'a> {
    pub ffmpeg: &'a Path,
    pub output: &'a Path,
    pub cancel: &'a media::Cancel,
    pub processed: &'a HashMap<String, PathBuf>,
    pub start: i64,
    pub end: i64,
}

fn audio_clip(clip: &Clip) -> Clip {
    let mut clip = clip.clone();
    let props = &clip.props;
    let keyframes = props
        .keyframes
        .as_ref()
        .map(|frames| {
            Box::new(crate::model::Keyframes {
                gain_db: frames.gain_db.clone(),
                ..Default::default()
            })
        })
        .filter(|frames| !frames.gain_db.is_empty());
    clip.props = crate::model::Properties {
        audio: props.audio.clone(),
        speed: props.speed.clone(),
        gain_db: props.gain_db,
        fade_in: props.fade_in,
        fade_out: props.fade_out,
        keyframes,
        ..Default::default()
    };
    clip.name.clear();
    clip.transition = None;
    clip
}
