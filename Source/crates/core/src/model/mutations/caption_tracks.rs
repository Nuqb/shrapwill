//! Adds generated captions to the timeline: on one track, or on a track for each speaker.

use super::super::*;
use super::titles::title_clip;

/// Where captions go, and what happens to clips already there.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CaptionPlacement {
    /// One text track for every caption.
    pub track_id: Option<String>,
    /// A track for each speaker: the one chosen for them, else the one with their name,
    /// else a new one.
    pub by_speaker: bool,
    pub existing: ExistingCaptions,
    /// The track chosen for a speaker: speaker id to track id.
    pub speaker_tracks: std::collections::BTreeMap<String, String>,
}

pub(super) fn add_captions(
    p: &mut Project,
    mut cues: Vec<CaptionCue>,
    placement: CaptionPlacement,
) -> Result<(), String> {
    if cues.is_empty() || cues.len() > 20_000 {
        return Err("Choose between 1 and 20,000 caption lines.".into());
    }
    if placement.by_speaker && placement.track_id.is_some() {
        return Err("Choose one caption track, or a track for each speaker.".into());
    }
    cues.sort_by_key(|cue| (cue.start, cue.end));
    let end = p.duration();
    for cue in &cues {
        cue.validate(end)?;
    }
    for id in placement.speaker_tracks.values() {
        let usable = |t: &Track| &t.id == id && !t.locked && t.is_text_track();
        if !p.tracks.iter().any(usable) {
            return Err("Choose an unlocked text track for each speaker.".into());
        }
    }
    let cues = make_room(p, cues, &placement)?;
    let fps = p.fps.fps();
    if placement.by_speaker {
        return add_by_speaker(p, cues, &placement, fps);
    }
    let Some(id) = placement.track_id else {
        let clips = caption_clips(cues, None, fps)?;
        p.tracks
            .insert(0, caption_track("Captions", "video", clips));
        return Ok(());
    };
    let track = (p.tracks.iter_mut())
        .find(|t| t.id == id && !t.locked && t.is_text_track())
        .ok_or("Choose an unlocked text track for the captions.")?;
    let clips = caption_clips(cues, track.text_default.as_deref(), fps)?;
    track.clips.extend(clips);
    Ok(())
}

/// How many of the cues would overlap a clip already on the track they are going to.
pub fn caption_conflicts(
    project: &Project,
    cues: &[CaptionCue],
    placement: &CaptionPlacement,
) -> usize {
    let tracks = &project.tracks;
    let taken = |cue: &&CaptionCue| {
        destination(tracks, cue, placement)
            .is_some_and(|track| tracks[track].clips.iter().any(|clip| covers(clip, cue)))
    };
    cues.iter().filter(taken).count()
}

/// Settles what happens where a cue overlaps a clip already on its track: the captions
/// there are removed, or the cue is left out. Returns the cues still to add.
fn make_room(
    p: &mut Project,
    mut cues: Vec<CaptionCue>,
    placement: &CaptionPlacement,
) -> Result<Vec<CaptionCue>, String> {
    match placement.existing {
        ExistingCaptions::Refuse => {}
        ExistingCaptions::Keep => {
            let tracks = &p.tracks;
            cues.retain(|cue| {
                destination(tracks, cue, placement)
                    .is_none_or(|track| !tracks[track].clips.iter().any(|clip| covers(clip, cue)))
            });
            if cues.is_empty() {
                return Err("Every new caption overlaps one that is already there.".into());
            }
        }
        ExistingCaptions::Replace => {
            let caption = |clip: &Clip| clip.title.as_ref().is_some_and(|t| t.caption.is_some());
            for cue in &cues {
                if let Some(track) = destination(&p.tracks, cue, placement) {
                    let clips = &mut p.tracks[track].clips;
                    clips.retain(|clip| !(caption(clip) && covers(clip, cue)));
                }
            }
        }
    }
    Ok(cues)
}

/// The existing track a cue is going to, if it is not going to a new one.
fn destination(tracks: &[Track], cue: &CaptionCue, placement: &CaptionPlacement) -> Option<usize> {
    if !placement.by_speaker {
        let id = placement.track_id.as_deref();
        return tracks.iter().position(|t| Some(t.id.as_str()) == id);
    }
    match placement.speaker_tracks.get(&cue.speaker.id) {
        Some(id) => tracks.iter().position(|t| &t.id == id),
        None => (tracks.iter()).position(|t| speaker_track(t, &cue.speaker.name)),
    }
}

fn covers(clip: &Clip, cue: &CaptionCue) -> bool {
    clip.start < cue.end && cue.start < clip.start + clip.duration
}

/// Puts each speaker's captions on the track chosen for them, or else on the unlocked text
/// track named after them, and makes a track for each speaker without one. A new track
/// takes the speaker's caption style as its text default, so later captions and titles on
/// it match.
fn add_by_speaker(
    p: &mut Project,
    cues: Vec<CaptionCue>,
    placement: &CaptionPlacement,
    fps: f64,
) -> Result<(), String> {
    let mut made: Vec<Track> = Vec::new();
    for cue in &cues {
        let name = &cue.speaker.name;
        let placed = destination(&p.tracks, cue, placement).is_some();
        if !placed && !made.iter().any(|t| speaker_track(t, name)) {
            let mut track = caption_track(name.trim(), "text", Vec::new());
            track.text_default = Some(Box::new(cue.style.clone().normalized()?));
            made.push(track);
        }
    }
    p.tracks.splice(0..0, made);
    for cue in cues {
        let track = destination(&p.tracks, &cue, placement).ok_or("Caption track not found.")?;
        let track = &mut p.tracks[track];
        let clip = caption_clip(cue, track.text_default.as_deref(), fps)?;
        track.clips.push(clip);
    }
    Ok(())
}

/// Whether a speaker's captions belong on this track: an unlocked text track with their name.
fn speaker_track(track: &Track, speaker: &str) -> bool {
    !track.locked && track.is_text_track() && same_name(&track.name, speaker)
}

fn same_name(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

fn caption_track(name: &str, kind: &str, clips: Vec<Clip>) -> Track {
    Track {
        text_default: None,
        id: id(),
        name: name.into(),
        kind: kind.into(),
        locked: false,
        muted: false,
        visible: true,
        clips,
    }
}

fn caption_clips(
    cues: Vec<CaptionCue>,
    default: Option<&StaticTitle>,
    fps: f64,
) -> Result<Vec<Clip>, String> {
    (cues.into_iter())
        .map(|cue| caption_clip(cue, default, fps))
        .collect()
}

/// A caption in the track's text default, or in the cue's own style without one.
fn caption_clip(cue: CaptionCue, default: Option<&StaticTitle>, fps: f64) -> Result<Clip, String> {
    let preset = match default {
        Some(preset) => preset.clone(),
        None => cue.style.normalized()?,
    };
    let mut title = preset.title;
    title.text = cue.text;
    title.caption = Some(cue.speaker);
    let mut clip = title_clip(cue.start, cue.end - cue.start, title);
    clip.props.x = preset.x;
    clip.props.y = preset.y;
    clip.props.video.transform_enabled = true;
    if let Some(mut picture) = preset.picture {
        picture.at_rate(fps);
        picture.apply(&mut clip.props);
    }
    Ok(clip)
}

/// Keeps a speaker's own track in step with their name. A track that holds only that
/// speaker's captions and is named after them is renamed with them. When another text
/// track already has the new name and is free at those times, the captions join it and
/// take its text default.
pub(super) fn follow_speaker(
    p: &mut Project,
    track_id: &str,
    was: &str,
    speaker: &CaptionSpeaker,
) -> Result<(), String> {
    let Some(from) = p.tracks.iter().position(|t| t.id == track_id) else {
        return Ok(());
    };
    let track = &p.tracks[from];
    let own = |clip: &Clip| {
        let caption = clip.title.as_ref().and_then(|title| title.caption.as_ref());
        caption.is_some_and(|caption| caption.id == speaker.id)
    };
    if !same_name(&track.name, was) || same_name(was, &speaker.name) || !track.clips.iter().all(own)
    {
        return Ok(());
    }
    let named = |t: &Track| t.id != track_id && speaker_track(t, &speaker.name);
    let free = |t: &Track| {
        !t.clips
            .iter()
            .any(|a| track.clips.iter().any(|b| overlap(a, b)))
    };
    let Some(to) = p.tracks.iter().position(|t| named(t) && free(t)) else {
        p.tracks[from].name = speaker.name.trim().into();
        return Ok(());
    };
    let fps = p.fps.fps();
    let moved = p.tracks.remove(from);
    let target = &mut p.tracks[if to > from { to - 1 } else { to }];
    for clip in moved.clips {
        let joined = join_track(clip, target.text_default.as_deref(), fps)?;
        target.clips.push(joined);
    }
    Ok(())
}

/// Moves a caption given to another speaker onto that speaker's own track, in its text
/// default, when another unlocked text track has their name and is free at that time.
/// Otherwise the caption stays where it is.
pub(super) fn follow_caption(p: &mut Project, clip_id: &str) -> Result<(), String> {
    let Some((from, clip)) = p.clip(clip_id) else {
        return Ok(());
    };
    let Some(speaker) = clip.title.as_ref().and_then(|title| title.caption.as_ref()) else {
        return Ok(());
    };
    if same_name(&from.name, &speaker.name) {
        return Ok(());
    }
    let home = |t: &Track| {
        t.id != from.id
            && speaker_track(t, &speaker.name)
            && !t.clips.iter().any(|other| overlap(other, clip))
    };
    let (Some(to), from) = (p.tracks.iter().position(home), from.id.clone()) else {
        return Ok(());
    };
    let fps = p.fps.fps();
    let source = (p.tracks.iter_mut()).find(|t| t.id == from);
    let Some(source) = source else {
        return Ok(());
    };
    let Some(at) = source.clips.iter().position(|clip| clip.id == clip_id) else {
        return Ok(());
    };
    let moved = source.clips.remove(at);
    let target = &mut p.tracks[to];
    let joined = join_track(moved, target.text_default.as_deref(), fps)?;
    target.clips.push(joined);
    Ok(())
}

fn overlap(a: &Clip, b: &Clip) -> bool {
    a.start < b.start + b.duration && b.start < a.start + a.duration
}

/// A caption moved to a track with a text default is redrawn in it, like a new caption.
fn join_track(clip: Clip, default: Option<&StaticTitle>, fps: f64) -> Result<Clip, String> {
    let (Some(preset), Some(title)) = (default, clip.title.as_ref()) else {
        return Ok(clip);
    };
    let Some(speaker) = title.caption.clone() else {
        return Ok(clip);
    };
    let cue = CaptionCue {
        start: clip.start,
        end: clip.start + clip.duration,
        speaker,
        text: title.text.clone(),
        style: preset.clone(),
    };
    Ok(Clip {
        id: clip.id,
        ..caption_clip(cue, Some(preset), fps)?
    })
}
