use super::super::*;
pub(super) fn apply(p: &mut Project, edit: Edit) -> Result<(), String> {
    match edit {
        Edit::Properties { id, props } => properties(p, id, props),
        Edit::StyleCaptionTrack { id } => style_caption_track(p, &id),
        Edit::ApplyTitleStyle { id, scope } => apply_title_style(p, &id, scope),
        Edit::SetCaptionSpeaker {
            track_id,
            from,
            speaker,
            style,
        } => {
            let style = style.map(|style| *style);
            for track_id in speaker_tracks(p, track_id, &from)? {
                let change = super::super::captions::SpeakerChange {
                    track_id: track_id.clone(),
                    from: from.clone(),
                    speaker: speaker.clone(),
                    style: style.clone(),
                };
                let was = super::super::captions::set_speaker(p, change)?;
                super::caption_tracks::follow_speaker(p, &track_id, &was, &speaker)?;
            }
            Ok(())
        }
        Edit::SetTitle { id, title } => set_title(p, id, title),
        Edit::AlignTitle {
            id,
            align,
            vertical_anchor,
        } => align_title(p, id, &align, vertical_anchor),
        Edit::SetTitleSlot { id, slot, text } => set_title_slot(p, id, slot, text),
        Edit::SetTransition { id, kind, frames } => set_transition(p, id, kind, frames),
        Edit::Relink { media_id, asset } => relink(p, media_id, asset),
        Edit::ReplaceMedia { id, media_id } => replace_media(p, id, media_id),
        _ => unreachable!("edit routed to the wrong mutation group"),
    }
}

/// The tracks on which to relabel a speaker: the one given, or with no track given, every
/// unlocked track that has captions by that speaker.
fn speaker_tracks(p: &Project, track_id: String, speaker: &str) -> Result<Vec<String>, String> {
    if !track_id.is_empty() {
        return Ok(vec![track_id]);
    }
    let speaks = |clip: &Clip| {
        let caption = clip.title.as_ref().and_then(|title| title.caption.as_ref());
        caption.is_some_and(|caption| caption.id == speaker)
    };
    let tracks: Vec<_> = (p.tracks.iter())
        .filter(|track| !track.locked && track.clips.iter().any(speaks))
        .map(|track| track.id.clone())
        .collect();
    if tracks.is_empty() {
        return Err("No unlocked caption track has that speaker.".into());
    }
    Ok(tracks)
}

fn properties(p: &mut Project, id: String, props: Properties) -> Result<(), String> {
    let selected = vec![id.clone()];
    ensure_unlocked(p, &selected)?;
    let clip = find_mut(p, &id)?;
    for (next, previous, family) in [
        (
            &props.original_filter,
            &clip.props.original_filter,
            "filter",
        ),
        (
            &props.original_effect,
            &clip.props.original_effect,
            "effect",
        ),
    ] {
        if next != previous && !crate::transition_sources::available_property(next, family) {
            return Err("This original preset is not yet available.".into());
        }
    }
    // Masks come from layouts such as split screens; property edits keep them.
    let mask = clip.props.mask.take();
    clip.props = props;
    clip.props.mask = mask;

    Ok(())
}

fn style_caption_track(p: &mut Project, id: &str) -> Result<(), String> {
    let caption = find_title(p, id)?.caption.is_some();
    if !caption {
        return Err("Select a caption.".into());
    }
    apply_title_style(p, id, TitleStyleScope::Track)
}

fn find_title<'a>(p: &'a Project, id: &str) -> Result<&'a Title, String> {
    p.tracks
        .iter()
        .flat_map(|t| &t.clips)
        .find(|c| c.id == id)
        .ok_or_else(|| "Title missing.".to_string())?
        .title
        .as_ref()
        .ok_or_else(|| "Select a title or caption.".to_string())
}

/// Copies a static title's look to the other titles of its kind: captions to
/// captions, plain titles to plain titles. Animated templates are left alone.
/// Project scope skips locked tracks; track scope refuses a locked track.
fn apply_title_style(p: &mut Project, id: &str, scope: TitleStyleScope) -> Result<(), String> {
    let source = find_title(p, id)?.clone();
    if source.template.is_some() {
        return Err("Animated titles keep their own design.".into());
    }
    let caption = source.caption.is_some();
    let home = p
        .tracks
        .iter()
        .position(|t| t.clips.iter().any(|c| c.id == id))
        .ok_or("Title missing.")?;
    if p.tracks[home].locked {
        return Err("Track locked.".into());
    }
    for (index, track) in p.tracks.iter_mut().enumerate() {
        let included = match scope {
            TitleStyleScope::Track => index == home,
            TitleStyleScope::Project => !track.locked,
        };
        if !included {
            continue;
        }
        for title in track.clips.iter_mut().filter_map(|c| c.title.as_mut()) {
            if title.template.is_some() || title.caption.is_some() != caption {
                continue;
            }
            title.format = source.format.clone();
            title.style = source.style.clone();
            title.color = source.color.clone();
            title.font_size = source.font_size;
            title.image_path = None;
        }
    }
    Ok(())
}

fn set_title(p: &mut Project, id: String, title: Title) -> Result<(), String> {
    ensure_unlocked(p, std::slice::from_ref(&id))?;
    if let Some(speaker) = &title.caption {
        speaker.validate()?;
    }
    let c = find_mut(p, &id)?;
    let spoke = |title: &Title| title.caption.as_ref().map(|speaker| speaker.id.clone());
    let respoken = c.title.as_ref().and_then(spoke) != spoke(&title);
    c.name = title
        .text
        .lines()
        .next()
        .unwrap_or("Title")
        .chars()
        .take(80)
        .collect();
    c.title = Some(Title {
        image_path: None,
        ..title
    });
    if respoken {
        super::caption_tracks::follow_caption(p, &id)?;
    }
    Ok(())
}

// Frame alignment is measured from the frame, so any earlier drag offset is cleared with it.
fn align_title(
    p: &mut Project,
    id: String,
    align: &str,
    anchor: super::super::TitleVerticalAnchor,
) -> Result<(), String> {
    if !matches!(align, "left" | "center" | "right") {
        return Err("Alignment must be left, center or right.".into());
    }
    if anchor == super::super::TitleVerticalAnchor::Style {
        return Err("Choose a top, middle or bottom alignment.".into());
    }
    ensure_unlocked(p, std::slice::from_ref(&id))?;
    let c = find_mut(p, &id)?;
    let title = c.title.as_mut().ok_or("This clip is not a title.")?;
    title.format.align = align.into();
    title.format.vertical_anchor = anchor;
    title.format.vertical = None;
    title.image_path = None;
    c.props.x = 0.;
    c.props.y = 0.;
    Ok(())
}

// Edits one editable text slot of a layered title; the clip name follows the first slot.
fn set_title_slot(p: &mut Project, id: String, slot: String, text: String) -> Result<(), String> {
    ensure_unlocked(p, std::slice::from_ref(&id))?;
    let c = find_mut(p, &id)?;
    let title = c.title.as_mut().ok_or("This clip is not a title.")?;
    let template = title
        .template
        .as_mut()
        .ok_or("This title has no editable text slots.")?;
    let target = template
        .slots
        .iter_mut()
        .find(|s| s.id == slot)
        .ok_or("Text slot not found.")?;
    target.text = text;
    let summary = template
        .slots
        .first()
        .map(|s| s.text.clone())
        .unwrap_or_default();
    title.text = summary.chars().take(2000).collect();
    title.image_path = None;
    c.name = summary
        .lines()
        .next()
        .filter(|line| !line.trim().is_empty())
        .unwrap_or("Title")
        .chars()
        .take(80)
        .collect();
    Ok(())
}

fn set_transition(p: &mut Project, id: String, kind: String, frames: i64) -> Result<(), String> {
    ensure_unlocked(p, std::slice::from_ref(&id))?;
    if kind == "none" {
        find_mut(p, &id)?.transition = None;
        return Ok(());
    }
    let (frames, delta) = transition_placement(p, &id, &kind, frames)?;
    if delta != 0 {
        let linked = linked_ids(p, std::slice::from_ref(&id));
        ensure_unlocked(p, &linked)?;
        for clip in p
            .tracks
            .iter_mut()
            .flat_map(|track| &mut track.clips)
            .filter(|c| linked.contains(&c.id))
        {
            clip.start = clip
                .start
                .checked_add(delta)
                .filter(|start| *start >= 0)
                .ok_or("The transition would move linked media before the timeline starts.")?;
        }
    }
    find_mut(p, &id)?.transition = Some(Transition { kind, frames });
    Ok(())
}

pub(in crate::model) fn transition_placement(
    p: &Project,
    id: &str,
    kind: &str,
    frames: i64,
) -> Result<(i64, i64), String> {
    if crate::transition_sources::unavailable(kind) {
        return Err(
            "The original transition has not been ported; the earlier approximation is disabled."
                .into(),
        );
    }
    let (track, clip) = p.clip(id).ok_or("Clip not found.")?;
    if track.kind != "video" {
        return Err("Transitions belong on video tracks.".into());
    }
    let frames = frames.max(1).min(clip.duration);
    let previous = track
        .clips
        .iter()
        .filter(|c| c.id != id && c.start < clip.start)
        .max_by_key(|c| c.start);
    if kind == "fade" && previous.is_none() {
        return Ok((frames, 0));
    }
    let prev =
        previous.ok_or("Place this clip after another clip on the same video track first.")?;
    // Keep distinct start times so repeated applications always identify the same predecessor.
    if prev.duration < 2 {
        return Err("The preceding clip needs at least two frames for a transition.".into());
    }
    let frames = frames.min(prev.duration - 1);
    Ok((frames, prev.start + prev.duration - frames - clip.start))
}

fn relink(p: &mut Project, media_id: String, mut asset: MediaAsset) -> Result<(), String> {
    asset.id = media_id.clone();
    let a = p
        .assets
        .iter_mut()
        .find(|a| a.id == media_id)
        .ok_or("Media not found.")?;
    *a = asset;
    if a.kind != "image" {
        for clip in p.tracks.iter_mut().flat_map(|t| &mut t.clips) {
            if clip.media_id.as_ref() == Some(&media_id) {
                clip.props.puppet = None;
            }
        }
    }

    Ok(())
}

fn replace_media(p: &mut Project, id: String, media_id: String) -> Result<(), String> {
    ensure_unlocked(p, std::slice::from_ref(&id))?;
    let asset = p
        .assets
        .iter()
        .find(|a| a.id == media_id)
        .ok_or("Media not found.")?
        .clone();
    let (track, clip) = p.clip(&id).ok_or("Clip not found.")?;
    if clip.media_id.is_none() {
        return Err("Only media clips can have their media replaced.".into());
    }
    if clip.link.is_some() {
        return Err("Separate linked audio before replacing this clip's media.".into());
    }
    let fits = if track.kind == "audio" {
        asset.has_audio
    } else {
        asset.kind != "audio"
    };
    if !fits {
        return Err(format!(
            "Choose media that can play on this {} track.",
            track.kind
        ));
    }
    let fps = p.fps.clone();
    let clip = find_mut(p, &id)?;
    if asset.kind != "image" {
        clip.props.puppet = None;
        clip.duration = clip.duration.min(fps.frames(asset.duration).max(1));
    }
    clip.media_id = Some(media_id);
    clip.name = asset.name;
    clip.source_in = 0.;
    clip.audio_enabled = asset.has_audio;
    // A masked cell (split screen) refits the new picture to cover its cell.
    if clip.props.mask.is_some() {
        let size = (
            f64::from(asset.width.max(1)),
            f64::from(asset.height.max(1)),
        );
        let mut props = std::mem::take(&mut clip.props);
        super::super::templates::cover_mask(p, &mut props, size);
        find_mut(p, &id)?.props = props;
    }
    Ok(())
}
