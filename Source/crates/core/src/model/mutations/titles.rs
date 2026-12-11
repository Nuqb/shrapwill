use super::super::*;
use super::creation::{free_title_start, overlay_track};

pub(super) struct TitleInsertion {
    title: Title,
    seconds: f64,
    placement: Option<(f64, f64)>,
    picture: Option<Box<TitlePicture>>,
    quick: bool,
    caption: bool,
}
impl TitleInsertion {
    pub(super) fn preset(style: String) -> Self {
        let caption = style == "manual-caption";
        let quick = caption || matches!(style.as_str(), "quick-text" | "quick-3d");
        let title = if caption {
            Title {
                text: "Your caption".into(),
                ..StaticTitle::caption_default().title
            }
        } else {
            Title::preset(style)
        };
        Self {
            title,
            seconds: 5.,
            placement: None,
            picture: None,
            quick,
            caption,
        }
    }
    pub(super) fn custom(preset: StaticTitle) -> Self {
        Self {
            title: preset.title,
            seconds: preset.seconds,
            placement: Some((preset.x, preset.y)),
            picture: preset.picture,
            quick: false,
            caption: false,
        }
    }
    pub(super) fn layered(template: Box<TitleTemplate>) -> Self {
        let seconds = template.duration;
        let mut title = Title::preset("plain".into());
        if let Some(slot) = template.slots.first() {
            title.text = slot.text.clone();
        }
        title.template = Some(template);
        Self {
            title,
            seconds,
            placement: None,
            picture: None,
            quick: false,
            caption: false,
        }
    }
    fn defaults<'a>(&self, track: &'a Track) -> Option<&'a StaticTitle> {
        track
            .text_default
            .as_deref()
            .filter(|_| self.title.template.is_none())
    }
    fn duration(&self, track: &Track, fps: &FrameRate) -> i64 {
        fps.frames(
            self.defaults(track)
                .map_or(self.seconds, |preset| preset.seconds),
        )
        .max(1)
    }
    fn clip(mut self, track: &Track, start: i64, duration: i64, fps: &FrameRate) -> Clip {
        if let Some(preset) = self.defaults(track) {
            let text = if self.quick && !preset.title.text.trim().is_empty() {
                preset.title.text.clone()
            } else {
                self.title.text
            };
            self.title = Title {
                text,
                ..preset.title.clone()
            };
            if self.picture.is_none() {
                self.picture = preset.picture.clone();
                self.placement = Some((preset.x, preset.y));
            }
        }
        if self.caption {
            self.title.caption = Some(CaptionSpeaker {
                id: "manual".into(),
                name: "Unassigned".into(),
            });
        }
        let mut clip = title_clip(start, duration, self.title);
        if let Some((x, y)) = self.placement {
            clip.props.x = x;
            clip.props.y = y;
            clip.props.video.transform_enabled = true;
        }
        if let Some(mut picture) = self.picture {
            picture.at_rate(fps.fps());
            picture.apply(&mut clip.props);
        }
        clip
    }
}

pub(super) fn insert_title(
    p: &mut Project,
    track_id: String,
    start: i64,
    insertion: TitleInsertion,
) -> Result<(), String> {
    let start = start.max(0);
    let automatic = track_id.is_empty();
    let fps = p.fps.clone();
    let track_id = overlay_track(p, track_id, "Titles", |track| {
        (track.is_text_track() || track.name.starts_with("Titles"))
            && (!insertion.quick
                || free_title_start(track, start, insertion.duration(track, &fps)) == start)
    });
    let track = p
        .tracks
        .iter_mut()
        .find(|t| t.id == track_id)
        .ok_or("Track not found.")?;
    if track.kind == "audio" || track.locked {
        return Err("Choose an unlocked text or video track.".into());
    }
    let duration = insertion.duration(track, &fps);
    let start = if automatic {
        free_title_start(track, start, duration)
    } else {
        start
    };
    let clip = insertion.clip(track, start, duration, &fps);
    track.clips.push(clip);
    Ok(())
}

pub(super) fn title_clip(start: i64, duration: i64, title: Title) -> Clip {
    Clip {
        id: id(),
        media_id: None,
        name: title.text.lines().next().unwrap_or("Title").into(),
        start,
        duration,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props: Properties::default(),
        title: Some(title),
        transition: None,
    }
}
