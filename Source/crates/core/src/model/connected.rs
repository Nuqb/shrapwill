//! Connected clips: with the project's `connected_clips` setting on, clips on other
//! tracks stay attached to the main-track clip they sit over. When an edit moves
//! main-track clips (closing gaps, inserting, trimming, dragging), the clips above
//! and below follow by the same amount.
use super::*;
use std::collections::{HashMap, HashSet};

/// A surviving main-track clip: its start and end before the edit, and how far it moved.
#[derive(Clone, Copy)]
struct Anchor {
    start: i64,
    end: i64,
    delta: i64,
}

fn main_track(p: &Project) -> Option<&Track> {
    p.tracks.iter().rev().find(|t| t.kind == "video")
}

fn anchors(before: &Track, after: &Track) -> Vec<Anchor> {
    let mut anchors: Vec<_> = before
        .clips
        .iter()
        .filter_map(|old| {
            let new = after.clips.iter().find(|c| c.id == old.id)?;
            Some(Anchor {
                start: old.start,
                end: old.start + old.duration,
                delta: new.start - old.start,
            })
        })
        .collect();
    anchors.sort_by_key(|a| a.start);
    anchors
}

/// How far a clip that started at `start` follows the main track. A clip over a main
/// clip moves with it. A clip over a gap or a removed clip moves with the next main
/// clip, but never before the end of the previous one, so it lands at the cut.
fn delta_at(anchors: &[Anchor], start: i64) -> i64 {
    if let Some(cover) = anchors
        .iter()
        .rev()
        .find(|a| a.start <= start && start < a.end)
    {
        return cover.delta;
    }
    let previous = anchors
        .iter()
        .filter(|a| a.end <= start)
        .max_by_key(|a| a.end);
    match anchors.iter().find(|a| a.start > start) {
        Some(next) => {
            let floor = previous.map(|p| p.end + p.delta).unwrap_or(0);
            (start + next.delta).max(floor) - start
        }
        None => previous.map(|p| p.delta).unwrap_or(0),
    }
}

/// Shifts for connected clips: linked groups move together from their earliest clip,
/// and clips the edit itself moved, clips linked to the main track and groups on
/// locked tracks stay where the edit left them.
fn connected_shifts(
    before: &Project,
    p: &Project,
    main_id: &str,
    anchors: &[Anchor],
) -> HashMap<String, i64> {
    let mut shifts = HashMap::new();
    let mut visited = HashSet::new();
    for clip in p
        .tracks
        .iter()
        .filter(|t| t.id != main_id)
        .flat_map(|t| &t.clips)
    {
        if visited.contains(&clip.id) {
            continue;
        }
        let group = linked_ids(p, std::slice::from_ref(&clip.id));
        visited.extend(group.iter().cloned());
        let mut starts = vec![];
        let mut movable = true;
        for id in &group {
            let (track, now) = p.clip(id).expect("linked clip exists");
            match before.clip(id) {
                Some((_, old)) if old.start == now.start => starts.push(old.start),
                _ => movable = false,
            }
            movable &= track.id != main_id && !track.locked;
        }
        let Some(start) = starts.iter().copied().min().filter(|_| movable) else {
            continue;
        };
        let delta = delta_at(anchors, start);
        if delta != 0 {
            shifts.extend(group.into_iter().map(|id| (id, delta)));
        }
    }
    shifts
}

pub(super) fn follow_main_track(before: &Project, p: &mut Project) -> Result<(), String> {
    if !p.connected_clips {
        return Ok(());
    }
    let (Some(old_main), Some(new_main)) = (main_track(before), main_track(p)) else {
        return Ok(());
    };
    if old_main.id != new_main.id {
        return Ok(());
    }
    let main_id = old_main.id.clone();
    let anchors = anchors(old_main, new_main);
    if anchors.iter().all(|a| a.delta == 0) {
        return Ok(());
    }
    let shifts = connected_shifts(before, p, &main_id, &anchors);
    if shifts.is_empty() {
        return Ok(());
    }
    // Overlaps the edit itself made are reported by its own checks, not here.
    let overlapping = timeline_rules::check_overlaps(before, p).is_err();
    for clip in p.tracks.iter_mut().flat_map(|t| &mut t.clips) {
        if let Some(delta) = shifts.get(&clip.id) {
            clip.start = clip
                .start
                .checked_add(*delta)
                .filter(|start| *start >= 0)
                .ok_or("A connected clip would move before the timeline starts.")?;
        }
    }
    if !overlapping && timeline_rules::check_overlaps(before, p).is_err() {
        return Err("Connected clips would overlap on another track. Make room for them or turn off Connected Clips.".into());
    }
    Ok(())
}
