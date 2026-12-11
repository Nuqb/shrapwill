use super::super::*;
use super::caption_tracks::{add_captions, CaptionPlacement};
use super::titles::{insert_title, TitleInsertion};
pub(super) fn apply(p: &mut Project, edit: Edit) -> Result<(), String> {
    match edit {
        Edit::AddClip {
            media_id,
            track_id,
            start,
        } => add_clip(p, media_id, track_id, start),
        Edit::AddTitle {
            track_id,
            start,
            style,
        } => insert_title(p, track_id, start, TitleInsertion::preset(style)),
        Edit::AddCustomTitle {
            track_id,
            start,
            preset,
        } => insert_title(
            p,
            track_id,
            start,
            TitleInsertion::custom(preset.normalized()?),
        ),
        Edit::AddCaptions {
            cues,
            track_id,
            by_speaker,
            existing,
            speaker_tracks,
        } => add_captions(
            p,
            cues,
            CaptionPlacement {
                track_id,
                by_speaker,
                existing,
                speaker_tracks,
            },
        ),
        Edit::AddSticker {
            media_id,
            track_id,
            start,
        } => add_sticker(p, media_id, track_id, start),
        Edit::AddEffectLayer {
            effect,
            name,
            track_id,
            start,
        } => add_effect_layer(p, (effect, name), track_id, start),
        Edit::AddTemplateTitle {
            track_id,
            start,
            template,
        } => insert_title(p, track_id, start, TitleInsertion::layered(template)),
        _ => unreachable!("edit routed to the wrong mutation group"),
    }
}

fn media_clip(p: &Project, media_id: String, start: i64) -> Result<(MediaAsset, Clip), String> {
    let a = p
        .assets
        .iter()
        .find(|a| a.id == media_id)
        .ok_or("Media not found.")?
        .clone();
    let duration = if a.kind == "image" {
        p.fps.frames(5.)
    } else {
        ((a.duration * p.fps.fps() + 0.0001).floor() as i64).max(1)
    };
    let clip = Clip {
        id: id(),
        media_id: Some(media_id),
        name: a.name.clone(),
        start: start.max(0),
        duration,
        source_in: 0.,
        link: None,
        audio_enabled: a.has_audio,
        props: Properties::default(),
        title: None,
        transition: None,
    };
    Ok((a, clip))
}
fn add_clip(p: &mut Project, media_id: String, track_id: String, start: i64) -> Result<(), String> {
    let (a, clip) = media_clip(p, media_id, start)?;
    let t = p
        .tracks
        .iter_mut()
        .find(|t| t.id == track_id)
        .ok_or("Track not found.")?;
    validate_destination(t, &a)?;
    t.clips.push(clip);

    Ok(())
}
fn add_sticker(
    p: &mut Project,
    media_id: String,
    track_id: String,
    start: i64,
) -> Result<(), String> {
    let (a, mut clip) = media_clip(p, media_id, start)?;
    if a.kind == "audio" {
        return Err("Stickers must be video or image media.".into());
    }
    let automatic = track_id.is_empty();
    let track_id = overlay_track(p, track_id, "Stickers", |t| t.name.starts_with("Stickers"));
    let t = p
        .tracks
        .iter_mut()
        .find(|t| t.id == track_id)
        .ok_or("Track not found.")?;
    validate_destination(t, &a)?;
    if automatic {
        clip.start = free_title_start(t, clip.start, clip.duration);
    }
    t.clips.push(clip);
    Ok(())
}

/// Reuses an unlocked overlay track recognized by `reusable`, or adds one on top.
pub(super) fn overlay_track(
    p: &mut Project,
    track_id: String,
    name: &str,
    reusable: impl Fn(&Track) -> bool,
) -> String {
    if !track_id.is_empty() {
        return track_id;
    }
    if let Some(track) = p.tracks.iter().find(|t| {
        (t.kind == "video" || name == "Titles" && t.kind == "text") && !t.locked && reusable(t)
    }) {
        return track.id.clone();
    }
    let tid = id();
    p.tracks.insert(
        0,
        Track {
            text_default: None,
            id: tid.clone(),
            name: format!(
                "{name} {}",
                p.tracks.iter().filter(|t| t.kind == "video").count()
            ),
            kind: "video".into(),
            locked: false,
            muted: false,
            visible: true,
            clips: vec![],
        },
    );
    tid
}
pub(super) fn free_title_start(t: &Track, mut start: i64, duration: i64) -> i64 {
    let mut occupied: Vec<_> = t.clips.iter().collect();
    occupied.sort_by_key(|c| c.start);
    for c in occupied {
        if c.start + c.duration <= start {
            continue;
        }
        if start
            .checked_add(duration)
            .is_some_and(|end| end <= c.start)
        {
            break;
        }
        start = c.start + c.duration;
    }
    start
}
/// True when an original effect or filter can be placed as an effect layer.
pub(in crate::model) fn layer_available(kind: &str) -> bool {
    !kind.is_empty()
        && (crate::transition_sources::available_property(kind, "effect")
            || crate::transition_sources::available_property(kind, "filter"))
}
/// The clip an effect layer uses; templates build the same shape.
pub(in crate::model) fn effect_layer_clip(
    effect: String,
    name: String,
    start: i64,
    duration: i64,
) -> Clip {
    Clip {
        id: id(),
        media_id: None,
        name: if name.trim().is_empty() {
            "Effect".into()
        } else {
            name.chars().take(80).collect()
        },
        start,
        duration,
        source_in: 0.,
        link: None,
        audio_enabled: false,
        props: {
            // Filters can be placed as clips too; both apply to everything below.
            let mut props = Properties {
                effect_strength: 1.,
                ..Properties::default()
            };
            if crate::transition_sources::available_property(&effect, "filter") {
                props.original_filter = effect;
            } else {
                props.original_effect = effect;
            }
            props
        },
        title: None,
        transition: None,
    }
}
fn add_effect_layer(
    p: &mut Project,
    (effect, name): (String, String),
    track_id: String,
    start: i64,
) -> Result<(), String> {
    if effect.is_empty() || !layer_available(&effect) {
        return Err("This effect is not available as an effect layer.".into());
    }
    let duration = p.fps.frames(5.);
    let automatic = track_id.is_empty();
    let track_id = overlay_track(p, track_id, "Effects", |t| t.name.starts_with("Effects"));
    let t = p
        .tracks
        .iter_mut()
        .find(|t| t.id == track_id)
        .ok_or("Track not found.")?;
    if t.kind != "video" || t.locked {
        return Err("Choose an unlocked video track.".into());
    }
    let start = if automatic {
        free_title_start(t, start.max(0), duration)
    } else {
        start.max(0)
    };
    t.clips
        .push(effect_layer_clip(effect, name, start, duration));
    Ok(())
}
fn validate_destination(t: &Track, a: &MediaAsset) -> Result<(), String> {
    if t.locked {
        return Err("Unlock this track before editing.".into());
    }
    if t.kind == "text" {
        return Err("Text tracks accept only text clips.".into());
    }
    if t.kind == "video" && a.kind == "audio" {
        return Err("Drop audio files onto an audio track.".into());
    }
    if t.kind == "audio" && (a.kind == "image" || !a.has_audio) {
        return Err("This media has no audio.".into());
    }

    Ok(())
}
