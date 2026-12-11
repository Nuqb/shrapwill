//! What a merge changed in the user's project, for review highlights, and what it skipped.
use super::clips::{content, index};
use crate::model::{Project, Track};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    Added,
    Removed,
    Changed,
}

/// One changed field, by its JSON path (`props.opacity`, `start`, `track`), with the
/// value it had in the user's project.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldChange {
    pub path: String,
    pub previous: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipChange {
    pub id: String,
    pub name: String,
    /// The clip's track after the merge, or before it for a removed clip.
    pub track_id: String,
    pub kind: ChangeKind,
    pub fields: Vec<FieldChange>,
    /// The removed clip's place, so review can show where it was.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackChange {
    pub id: String,
    pub name: String,
    pub kind: ChangeKind,
    pub fields: Vec<FieldChange>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentChanges {
    pub clips: Vec<ClipChange>,
    pub tracks: Vec<TrackChange>,
    pub media_added: Vec<String>,
    pub settings: Vec<FieldChange>,
}

impl AgentChanges {
    /// Number of separate things changed, as shown to the user.
    pub fn count(&self) -> usize {
        self.clips.len() + self.tracks.len() + self.media_added.len() + self.settings.len()
    }
    pub fn is_empty(&self) -> bool {
        self.count() == 0
    }
}

/// A change of the agent's that was not applied, and why.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skip {
    /// `clip`, `track`, `media` or `setting`.
    pub kind: String,
    pub id: String,
    pub name: String,
    pub reason: String,
}

impl Skip {
    fn new(kind: &str, id: &str, name: impl Into<String>, reason: &str) -> Self {
        Self {
            kind: kind.into(),
            id: id.into(),
            name: name.into(),
            reason: reason.into(),
        }
    }
    pub(super) fn clip(id: &str, name: impl Into<String>, reason: &str) -> Self {
        Self::new("clip", id, name, reason)
    }
    pub(super) fn track(id: &str, name: &str, reason: &str) -> Self {
        Self::new("track", id, name, reason)
    }
    pub(super) fn media(id: &str, name: impl Into<String>, reason: &str) -> Self {
        Self::new("media", id, name, reason)
    }
    pub(super) fn setting(field: &str) -> Self {
        Self::new("setting", field, field, "You changed this setting too.")
    }
}

/// Lists every difference between the user's project and the merged one. The merge
/// starts from the user's project, so each difference is one of the agent's changes.
pub(super) fn describe(user: &Project, out: &Project) -> AgentChanges {
    AgentChanges {
        clips: clip_changes(user, out),
        tracks: track_changes(user, out),
        media_added: out
            .assets
            .iter()
            .filter(|a| !user.assets.iter().any(|u| u.id == a.id))
            .map(|a| a.id.clone())
            .collect(),
        settings: setting_changes(user, out),
    }
}

fn clip_changes(user: &Project, out: &Project) -> Vec<ClipChange> {
    let (before, after) = (index(user), index(out));
    let mut changes = vec![];
    for track in &out.tracks {
        for clip in &track.clips {
            let change = match before.get(clip.id.as_str()) {
                None => ChangeKind::Added,
                Some((t, c)) if *t == track.id && content(c) == content(clip) => continue,
                Some(_) => ChangeKind::Changed,
            };
            let mut fields = vec![];
            if let Some((old_track, old)) = before.get(clip.id.as_str()) {
                if *old_track != track.id {
                    fields.push(FieldChange {
                        path: "track".into(),
                        previous: Value::from(*old_track),
                    });
                }
                diff(&json(&content(old)), &json(&content(clip)), "", &mut fields);
            }
            changes.push(ClipChange {
                id: clip.id.clone(),
                name: clip.name.clone(),
                track_id: track.id.clone(),
                kind: change,
                fields,
                start: None,
                duration: None,
            });
        }
    }
    for track in &user.tracks {
        for clip in track
            .clips
            .iter()
            .filter(|c| !after.contains_key(c.id.as_str()))
        {
            changes.push(ClipChange {
                id: clip.id.clone(),
                name: clip.name.clone(),
                track_id: track.id.clone(),
                kind: ChangeKind::Removed,
                fields: vec![],
                start: Some(clip.start),
                duration: Some(clip.duration),
            });
        }
    }
    changes
}

fn header_json(t: &Track) -> Value {
    let mut value = json(t);
    if let Value::Object(map) = &mut value {
        map.remove("clips");
    }
    value
}

fn track_changes(user: &Project, out: &Project) -> Vec<TrackChange> {
    let find = |p: &'_ Project, id: &str| p.tracks.iter().find(|t| t.id == id).map(header_json);
    let mut changes = vec![];
    for t in &out.tracks {
        let (kind, fields) = match find(user, &t.id) {
            None => (ChangeKind::Added, vec![]),
            Some(old) => {
                let mut fields = vec![];
                diff(&old, &header_json(t), "", &mut fields);
                if fields.is_empty() {
                    continue;
                }
                (ChangeKind::Changed, fields)
            }
        };
        changes.push(TrackChange {
            id: t.id.clone(),
            name: t.name.clone(),
            kind,
            fields,
        });
    }
    for t in user.tracks.iter().filter(|t| find(out, &t.id).is_none()) {
        changes.push(TrackChange {
            id: t.id.clone(),
            name: t.name.clone(),
            kind: ChangeKind::Removed,
            fields: vec![],
        });
    }
    changes
}

fn setting_changes(user: &Project, out: &Project) -> Vec<FieldChange> {
    let settings = |p: &Project| {
        let mut value = json(p);
        if let Value::Object(map) = &mut value {
            map.retain(|k, _| !matches!(k.as_str(), "assets" | "tracks" | "id" | "version"));
        }
        value
    };
    let mut fields = vec![];
    diff(&settings(user), &settings(out), "", &mut fields);
    fields
}

fn json(value: &impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or(Value::Null)
}

/// Collects the paths where `old` and `new` differ, descending into objects only;
/// a changed list counts as one change.
fn diff(old: &Value, new: &Value, prefix: &str, out: &mut Vec<FieldChange>) {
    if old == new {
        return;
    }
    match (old, new) {
        (Value::Object(a), Value::Object(b)) => {
            let keys = a.keys().chain(b.keys().filter(|k| !a.contains_key(*k)));
            for key in keys {
                let path = if prefix.is_empty() {
                    key.clone()
                } else {
                    format!("{prefix}.{key}")
                };
                let (x, y) = (a.get(key), b.get(key));
                diff(
                    x.unwrap_or(&Value::Null),
                    y.unwrap_or(&Value::Null),
                    &path,
                    out,
                );
            }
        }
        _ => out.push(FieldChange {
            path: prefix.into(),
            previous: old.clone(),
        }),
    }
}
