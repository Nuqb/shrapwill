use super::super::*;
pub(super) fn apply(p: &mut Project, edit: Edit) -> Result<(), String> {
    match edit {
        Edit::Move {
            ids,
            delta,
            target_track,
        } => move_clips(p, ids, delta, target_track),
        Edit::Trim { id, edge, frame } => trim(p, id, edge, frame),
        Edit::Split { ids, frame } => split(p, ids, frame),
        Edit::TrimToPlayhead {
            ids,
            edge,
            frame,
            ripple,
        } => trim_to_playhead(p, ids, &edge, frame, ripple),
        _ => unreachable!("edit routed to the wrong mutation group"),
    }
}

fn move_clips(
    p: &mut Project,
    ids: Vec<String>,
    delta: i64,
    target_track: Option<String>,
) -> Result<(), String> {
    let selected = linked_ids(p, &ids);
    ensure_unlocked(p, &selected)?;
    let earliest = p
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter(|c| selected.contains(&c.id))
        .map(|c| c.start)
        .min()
        .unwrap_or(0);
    let delta = delta.max(-earliest);
    let single = ids
        .first()
        .and_then(|x| p.clip(x))
        .map(|(t, _)| (t.id.clone(), t.kind.clone()));
    for t in &mut p.tracks {
        for c in &mut t.clips {
            if selected.contains(&c.id) {
                c.start += delta
            }
        }
    }
    if let (Some(target), Some((source, kind))) = (target_track, single) {
        if target != source {
            let dest = p
                .tracks
                .iter()
                .find(|t| t.id == target)
                .ok_or("Track not found.")?;
            let moving_titles = kind != "audio"
                && dest.kind != "audio"
                && p.tracks
                    .iter()
                    .find(|track| track.id == source)
                    .is_some_and(|track| {
                        track
                            .clips
                            .iter()
                            .filter(|c| ids.contains(&c.id))
                            .all(|c| c.title.is_some())
                    });
            if dest.locked || dest.kind != kind && !moving_titles {
                return Err("Choose an unlocked track of the same type.".into());
            }
            let default = dest.text_default.clone();
            let fps = p.fps.fps();
            let ti = p.tracks.iter().position(|t| t.id == source).unwrap();
            let mut moved = vec![];
            p.tracks[ti].clips.retain(|c| {
                if ids.contains(&c.id) {
                    moved.push(c.clone());
                    false
                } else {
                    true
                }
            });
            if let Some(preset) = default.as_deref() {
                for clip in &mut moved {
                    super::text_defaults::adopt(clip, preset, fps);
                }
            }
            p.tracks
                .iter_mut()
                .find(|t| t.id == target)
                .unwrap()
                .clips
                .extend(moved);
        }
    }

    Ok(())
}

fn trim(p: &mut Project, id: String, edge: String, frame: i64) -> Result<(), String> {
    let selected = linked_ids(p, std::slice::from_ref(&id));
    ensure_unlocked(p, &selected)?;
    let (_, original) = p.clip(&id).ok_or("Clip not found.")?;
    let original = original.clone();
    let mut delta = if edge == "left" {
        frame - original.start
    } else {
        frame - (original.start + original.duration)
    };
    for (_, c) in p
        .tracks
        .iter()
        .flat_map(|t| t.clips.iter().map(move |c| (t, c)))
        .filter(|(_, c)| selected.contains(&c.id))
    {
        if edge == "left" {
            delta = delta.max(-c.start).min(c.duration - 1);
            if c.title.is_none() {
                delta = delta.max(-p.fps.frames(c.source_in));
            }
        } else {
            delta = delta.max(1 - c.duration);
            if let Some(a) = c
                .media_id
                .as_ref()
                .and_then(|mid| p.assets.iter().find(|a| &a.id == mid))
            {
                if a.kind != "image" {
                    delta = delta
                        .min(((a.duration - c.source_in) * p.fps.fps()).floor() as i64 - c.duration)
                }
            }
        }
    }
    for t in &mut p.tracks {
        for c in &mut t.clips {
            if selected.contains(&c.id) {
                if edge == "left" {
                    c.start += delta;
                    c.duration -= delta;
                    c.source_in = (c.source_in + p.fps.seconds(delta)).max(0.);
                    if let Some(range) = &mut c.props.effect_range {
                        for edge in range {
                            *edge = edge.saturating_sub(delta);
                        }
                    }
                    if let Some(mask) = &mut c.props.mask {
                        mask.shift(p.fps.seconds(delta));
                    }
                    if let Some(keys) = &mut c.props.keyframes {
                        keys.shift(p.fps.seconds(delta));
                    }
                } else {
                    c.duration += delta
                }
                c.props.fade_in = c.props.fade_in.min(c.duration);
                c.props.fade_out = c.props.fade_out.min(c.duration);
                if let Some(tr) = &mut c.transition {
                    tr.frames = tr.frames.min(c.duration)
                }
            }
        }
    }

    Ok(())
}

fn split(p: &mut Project, ids: Vec<String>, frame: i64) -> Result<(), String> {
    let selected = linked_ids(p, &ids);
    ensure_unlocked(p, &selected)?;
    let mut right_links = std::collections::HashMap::new();
    for t in &mut p.tracks {
        let mut added = vec![];
        for c in &mut t.clips {
            if selected.contains(&c.id) && frame > c.start && frame < c.start + c.duration {
                let mut r = c.clone();
                r.id = id();
                r.start = frame;
                r.duration = c.start + c.duration - frame;
                r.source_in += p.fps.seconds(frame - c.start);
                if let Some(range) = &mut r.props.effect_range {
                    for edge in range {
                        *edge = edge.saturating_sub(frame - c.start);
                    }
                }
                if let Some(mask) = &mut r.props.mask {
                    mask.shift(p.fps.seconds(frame - c.start));
                }
                if let Some(keys) = &mut r.props.keyframes {
                    keys.shift(p.fps.seconds(frame - c.start));
                }
                r.transition = None;
                r.link = c
                    .link
                    .as_ref()
                    .map(|k| right_links.entry(k.clone()).or_insert_with(id).clone());
                c.duration = frame - c.start;
                if let Some(tr) = &mut c.transition {
                    tr.frames = tr.frames.min(c.duration)
                }
                added.push(r)
            }
        }
        t.clips.extend(added)
    }

    Ok(())
}

fn clip_ids(p: &Project) -> std::collections::HashSet<String> {
    p.tracks
        .iter()
        .flat_map(|t| &t.clips)
        .map(|c| c.id.clone())
        .collect()
}

/// Splits the clips the playhead crosses and removes the piece before (`left`) or
/// after (`right`) it. Linked partners the playhead does not cross are left alone.
fn trim_to_playhead(
    p: &mut Project,
    ids: Vec<String>,
    edge: &str,
    frame: i64,
    ripple: bool,
) -> Result<(), String> {
    if edge != "left" && edge != "right" {
        return Err("Choose the start or end of the clip to trim.".into());
    }
    let linked = linked_ids(p, &ids);
    let crossing: Vec<String> = p
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter(|c| linked.contains(&c.id) && frame > c.start && frame < c.start + c.duration)
        .map(|c| c.id.clone())
        .collect();
    if crossing.is_empty() {
        return Err("Place the playhead inside a clip to trim it.".into());
    }
    let before = clip_ids(p);
    split(p, crossing.clone(), frame)?;
    let removed: Vec<String> = if edge == "left" {
        crossing
    } else {
        clip_ids(p).difference(&before).cloned().collect()
    };
    super::links::remove_clips(p, &removed, ripple)
}
