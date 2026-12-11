//! Merge of project settings, media and tracks (everything except the clips).
use super::changes::Skip;
use super::Sides;
use crate::model::{MediaAsset, Project, Track};
use std::collections::HashSet;

/// Takes `agent`'s value of a field when only the agent changed it.
fn merge_field<T: PartialEq + Clone>(
    field: &str,
    [base, agent, user]: [&T; 3],
    out: &mut T,
    skipped: &mut Vec<Skip>,
) {
    if agent == base || agent == user {
        return;
    }
    if user == base {
        *out = agent.clone();
    } else {
        skipped.push(Skip::setting(field));
    }
}

pub(super) fn merge_settings(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) {
    let Sides { base, agent, user } = sides;
    merge_field(
        "name",
        [&base.name, &agent.name, &user.name],
        &mut out.name,
        skipped,
    );
    merge_field(
        "width",
        [&base.width, &agent.width, &user.width],
        &mut out.width,
        skipped,
    );
    merge_field(
        "height",
        [&base.height, &agent.height, &user.height],
        &mut out.height,
        skipped,
    );
    merge_field(
        "fps",
        [&base.fps, &agent.fps, &user.fps],
        &mut out.fps,
        skipped,
    );
    merge_field(
        "magneticTimeline",
        [
            &base.magnetic_timeline,
            &agent.magnetic_timeline,
            &user.magnetic_timeline,
        ],
        &mut out.magnetic_timeline,
        skipped,
    );
    merge_field(
        "autoRipple",
        [&base.auto_ripple, &agent.auto_ripple, &user.auto_ripple],
        &mut out.auto_ripple,
        skipped,
    );
    merge_field(
        "connectedClips",
        [
            &base.connected_clips,
            &agent.connected_clips,
            &user.connected_clips,
        ],
        &mut out.connected_clips,
        skipped,
    );
}

/// Compares media without the artwork that background preparation fills in.
fn same_asset(a: Option<&MediaAsset>, b: Option<&MediaAsset>) -> bool {
    let strip = |a: &MediaAsset| {
        let mut a = a.clone();
        a.preview_path = None;
        a.thumbnail_path = None;
        a.waveform = Default::default();
        a.analysis = Default::default();
        a
    };
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => strip(a) == strip(b),
        _ => false,
    }
}

fn asset<'a>(p: &'a Project, id: &str) -> Option<&'a MediaAsset> {
    p.assets.iter().find(|a| a.id == id)
}

pub(super) fn merge_assets(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) {
    let Sides { base, agent, user } = sides;
    let ids = agent
        .assets
        .iter()
        .chain(&base.assets)
        .map(|a| a.id.as_str());
    let ids: Vec<&str> = ids.collect::<HashSet<_>>().into_iter().collect();
    for id in ids {
        let [b, a, u] = [asset(base, id), asset(agent, id), asset(user, id)];
        if same_asset(b, a) || same_asset(a, u) {
            continue;
        }
        if !same_asset(b, u) {
            let name = a.or(b).map(|a| a.name.clone()).unwrap_or_default();
            skipped.push(Skip::media(id, name, "You changed this media too."));
            continue;
        }
        match a {
            Some(a) => match out.assets.iter_mut().find(|x| x.id == id) {
                Some(slot) => *slot = a.clone(),
                None => out.assets.push(a.clone()),
            },
            // Media the agent removed stays while any clip still uses it.
            None if !uses_media(out, id) => out.assets.retain(|x| x.id != id),
            None => {}
        }
    }
}

fn uses_media(p: &Project, id: &str) -> bool {
    p.tracks
        .iter()
        .flat_map(|t| &t.clips)
        .any(|c| c.media_id.as_deref() == Some(id))
}

fn same_header(a: Option<&Track>, b: Option<&Track>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => {
            a.name == b.name
                && a.kind == b.kind
                && a.locked == b.locked
                && a.muted == b.muted
                && a.visible == b.visible
                && a.text_default == b.text_default
        }
        _ => false,
    }
}

fn track<'a>(p: &'a Project, id: &str) -> Option<&'a Track> {
    p.tracks.iter().find(|t| t.id == id)
}

fn header(t: &Track) -> Track {
    Track {
        text_default: t.text_default.clone(),
        id: t.id.clone(),
        name: t.name.clone(),
        kind: t.kind.clone(),
        locked: t.locked,
        muted: t.muted,
        visible: t.visible,
        clips: vec![],
    }
}

/// Adds the agent's new tracks (empty; their clips follow) and takes its header
/// changes. Removing tracks waits until the clips are merged.
pub(super) fn merge_track_headers(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) {
    let Sides { base, agent, user } = sides;
    for a in &agent.tracks {
        let (b, u) = (track(base, &a.id), track(user, &a.id));
        if same_header(b, Some(a)) || same_header(Some(a), u) {
            continue;
        }
        match (b, u) {
            (None, None) => out.tracks.push(header(a)),
            (Some(_), Some(_)) if same_header(b, u) => {
                let slot = out.tracks.iter_mut().find(|t| t.id == a.id);
                if let Some(slot) = slot {
                    let clips = std::mem::take(&mut slot.clips);
                    *slot = Track { clips, ..header(a) };
                }
            }
            (Some(_), None) => skipped.push(Skip::track(&a.id, &a.name, "You deleted this track.")),
            _ => skipped.push(Skip::track(&a.id, &a.name, "You changed this track too.")),
        }
    }
}

/// Removes tracks the agent deleted, unless the user changed them or they still hold clips.
pub(super) fn remove_agent_tracks(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) {
    let Sides { base, agent, user } = sides;
    for b in &base.tracks {
        if track(agent, &b.id).is_some() || track(user, &b.id).is_none() {
            continue;
        }
        let keep = match track(out, &b.id) {
            None => continue,
            Some(t) if !t.clips.is_empty() => Some("It still has your clips."),
            Some(_) if !same_header(Some(b), track(user, &b.id)) => Some("You changed this track."),
            Some(_) => None,
        };
        match keep {
            Some(reason) => skipped.push(Skip::track(&b.id, &b.name, reason)),
            None => out.tracks.retain(|t| t.id != b.id),
        }
    }
}

/// Relative order of the tracks that exist in both projects.
fn common_order(p: &Project, other: &Project) -> Vec<String> {
    p.tracks
        .iter()
        .filter(|t| track(other, &t.id).is_some())
        .map(|t| t.id.clone())
        .collect()
}

/// Keeps the user's track order unless only the agent reordered tracks, then places
/// tracks that only one side has after the track that preceded them there.
pub(super) fn merge_track_order(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) {
    let Sides { base, agent, user } = sides;
    let agent_moved = common_order(agent, base) != common_order(base, agent);
    let user_moved = common_order(user, base) != common_order(base, user);
    if agent_moved && user_moved {
        skipped.push(Skip::setting("trackOrder"));
    }
    let (primary, secondary) = if agent_moved && !user_moved {
        (agent, user)
    } else {
        (user, agent)
    };
    let present: HashSet<&str> = out.tracks.iter().map(|t| t.id.as_str()).collect();
    let mut order: Vec<String> = primary
        .tracks
        .iter()
        .map(|t| t.id.clone())
        .filter(|id| present.contains(id.as_str()))
        .collect();
    for (i, t) in secondary.tracks.iter().enumerate() {
        if !present.contains(t.id.as_str()) || order.contains(&t.id) {
            continue;
        }
        let before = secondary.tracks[..i]
            .iter()
            .rev()
            .find_map(|p| order.iter().position(|o| *o == p.id));
        order.insert(before.map_or(0, |i| i + 1), t.id.clone());
    }
    for t in &out.tracks {
        if !order.contains(&t.id) {
            order.push(t.id.clone());
        }
    }
    let mut tracks = std::mem::take(&mut out.tracks);
    for id in order {
        if let Some(i) = tracks.iter().position(|t| t.id == id) {
            out.tracks.push(tracks.swap_remove(i));
        }
    }
}
