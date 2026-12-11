//! Clip-level merge: linked clips move together, and the agent's clips give way when
//! they would overlap the user's.
use super::changes::Skip;
use super::Sides;
use crate::model::{Clip, Project};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Where a clip is in one version of the project.
pub(super) type Placed = Option<(String, Clip)>;

/// Clips taken from the draft, keyed by id, with the user's version they replaced.
pub(super) type Applied = BTreeMap<String, Placed>;

pub(super) fn index(project: &Project) -> HashMap<&str, (&str, &Clip)> {
    project
        .tracks
        .iter()
        .flat_map(|t| {
            t.clips
                .iter()
                .map(move |c| (c.id.as_str(), (t.id.as_str(), c)))
        })
        .collect()
}

fn placed(map: &HashMap<&str, (&str, &Clip)>, id: &str) -> Placed {
    map.get(id).map(|(t, c)| (t.to_string(), (*c).clone()))
}

/// Compares clips without the rendered title picture, which background work refreshes.
pub(super) fn same_place(a: &Placed, b: &Placed) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some((ta, a)), Some((tb, b))) => ta == tb && content(a) == content(b),
        _ => false,
    }
}

pub(super) fn content(clip: &Clip) -> Clip {
    let mut clip = clip.clone();
    if let Some(title) = clip.title.as_mut() {
        title.image_path = None;
    }
    clip
}

struct Versions<'a> {
    base: HashMap<&'a str, (&'a str, &'a Clip)>,
    agent: HashMap<&'a str, (&'a str, &'a Clip)>,
    user: HashMap<&'a str, (&'a str, &'a Clip)>,
}

impl Versions<'_> {
    fn states(&self, id: &str) -> [Placed; 3] {
        [
            placed(&self.base, id),
            placed(&self.agent, id),
            placed(&self.user, id),
        ]
    }
}

/// Groups clip ids that share a link in any version, so linked video and audio are
/// taken or skipped together.
fn link_groups(projects: [&Project; 3]) -> BTreeMap<String, Vec<String>> {
    let mut parent: HashMap<String, String> = HashMap::new();
    fn root(parent: &mut HashMap<String, String>, id: &str) -> String {
        let mut cur = id.to_string();
        while let Some(next) = parent.get(&cur).filter(|n| **n != cur) {
            cur = next.clone();
        }
        cur
    }
    let mut first_by_link: HashMap<(usize, String), String> = HashMap::new();
    for (i, p) in projects.iter().enumerate() {
        for clip in p.tracks.iter().flat_map(|t| &t.clips) {
            parent
                .entry(clip.id.clone())
                .or_insert_with(|| clip.id.clone());
            let Some(link) = &clip.link else { continue };
            let first = first_by_link
                .entry((i, link.clone()))
                .or_insert_with(|| clip.id.clone())
                .clone();
            let (a, b) = (root(&mut parent, &first), root(&mut parent, &clip.id));
            if a != b {
                parent.insert(b, a);
            }
        }
    }
    let ids: Vec<String> = parent.keys().cloned().collect();
    let mut groups: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for id in ids {
        let r = root(&mut parent, &id);
        groups.entry(r).or_default().push(id);
    }
    for members in groups.values_mut() {
        members.sort();
    }
    groups
}

pub(super) fn merge_clips(sides: Sides, out: &mut Project, skipped: &mut Vec<Skip>) -> Applied {
    let Sides { base, agent, user } = sides;
    let versions = Versions {
        base: index(base),
        agent: index(agent),
        user: index(user),
    };
    let tracks: HashSet<String> = out.tracks.iter().map(|t| t.id.clone()).collect();
    let mut applied = Applied::new();
    for members in link_groups([base, agent, user]).into_values() {
        let changed: Vec<(String, [Placed; 3])> = members
            .iter()
            .map(|id| (id.clone(), versions.states(id)))
            .filter(|(_, [b, a, _])| !same_place(b, a))
            .collect();
        if changed.is_empty() {
            continue;
        }
        if let Some(reason) = group_conflict(&changed, &tracks) {
            skip_group(&changed, reason, skipped);
            continue;
        }
        for (id, [_, agent_state, user_state]) in changed {
            if same_place(&agent_state, &user_state) {
                continue;
            }
            place(out, &id, agent_state);
            applied.insert(id, user_state);
        }
    }
    sort_tracks(out, &applied);
    applied
}

fn group_conflict(
    changed: &[(String, [Placed; 3])],
    tracks: &HashSet<String>,
) -> Option<&'static str> {
    for (_, [base, agent, user]) in changed {
        if !same_place(base, user) && !same_place(agent, user) {
            return Some(if user.is_none() {
                "You deleted this clip."
            } else {
                "You changed this clip too."
            });
        }
        if agent.as_ref().is_some_and(|(t, _)| !tracks.contains(t)) {
            return Some("You deleted its track.");
        }
    }
    None
}

fn skip_group(changed: &[(String, [Placed; 3])], reason: &str, skipped: &mut Vec<Skip>) {
    for (id, [base, agent, _]) in changed {
        let name = agent
            .as_ref()
            .or(base.as_ref())
            .map(|(_, c)| c.name.clone());
        skipped.push(Skip::clip(id, name.unwrap_or_default(), reason));
    }
}

/// Puts the clip where `state` says, or removes it when `state` is `None`.
fn place(out: &mut Project, id: &str, state: Placed) {
    for track in &mut out.tracks {
        track.clips.retain(|c| c.id != id);
    }
    if let Some((track_id, clip)) = state {
        if let Some(track) = out.tracks.iter_mut().find(|t| t.id == track_id) {
            track.clips.push(clip);
        }
    }
}

fn sort_tracks(out: &mut Project, applied: &Applied) {
    if applied.is_empty() {
        return;
    }
    for track in &mut out.tracks {
        track.clips.sort_by_key(|c| c.start);
    }
}

fn overlap(a: &Clip, b: &Clip) -> i64 {
    (a.start + a.duration).min(b.start + b.duration) - a.start.max(b.start)
}

/// How much two clips may overlap: as much as they already did in either version.
fn allowed(version: &Project, a: &str, b: &str) -> i64 {
    match (version.clip(a), version.clip(b)) {
        (Some((ta, a)), Some((tb, b))) if ta.id == tb.id => overlap(a, b).max(0),
        _ => 0,
    }
}

fn find_overlap(
    out: &Project,
    agent: &Project,
    user: &Project,
    applied: &Applied,
) -> Option<String> {
    for track in &out.tracks {
        for (i, a) in track.clips.iter().enumerate() {
            let later = track.clips[i + 1..].iter();
            for b in later.take_while(|b| b.start < a.start + a.duration) {
                let limit = allowed(user, &a.id, &b.id).max(allowed(agent, &a.id, &b.id));
                if overlap(a, b) <= limit {
                    continue;
                }
                if applied.contains_key(&b.id) {
                    return Some(b.id.clone());
                }
                if applied.contains_key(&a.id) {
                    return Some(a.id.clone());
                }
            }
        }
    }
    None
}

/// Returns the agent's clips that would overlap the user's to the user's version.
pub(super) fn resolve_overlaps(
    Sides { agent, user, .. }: Sides,
    out: &mut Project,
    applied: &mut Applied,
    skipped: &mut Vec<Skip>,
) {
    let groups = link_groups([user, agent, user]);
    let group_of: HashMap<&str, &Vec<String>> = groups
        .values()
        .flat_map(|members| members.iter().map(move |id| (id.as_str(), members)))
        .collect();
    while let Some(id) = find_overlap(out, agent, user, applied) {
        let members = group_of
            .get(id.as_str())
            .map(|m| m.to_vec())
            .unwrap_or(vec![id]);
        for member in members {
            let Some(user_state) = applied.remove(&member) else {
                continue;
            };
            let name = out
                .clip(&member)
                .map(|(_, c)| c.name.clone())
                .unwrap_or_default();
            place(out, &member, user_state);
            skipped.push(Skip::clip(&member, name, "It would overlap your clips."));
        }
        for track in &mut out.tracks {
            track.clips.sort_by_key(|c| c.start);
        }
    }
}
