//! Three-way merge of an AI agent's draft into the user's project.
//!
//! The agent edits a copy of the project (`agent`) taken at `base` while the user keeps
//! editing (`user`). Merging compares the three versions entity by entity: whatever only
//! the agent changed is taken from the draft, whatever only the user changed stays, and
//! where both changed the same thing the user's version wins and the agent's change is
//! reported as skipped. New entities keep the ids the draft gave them.
mod changes;
mod clips;
mod project;

pub use changes::{AgentChanges, ChangeKind, ClipChange, FieldChange, Skip, TrackChange};

use super::Project;

/// The merged project with what the agent changed in it and what could not be applied.
#[derive(Debug, Clone)]
pub struct Merged {
    pub project: Project,
    pub changes: AgentChanges,
    pub skipped: Vec<Skip>,
}

/// The three versions being merged: where the draft started, the draft, and the user's.
#[derive(Clone, Copy)]
pub(super) struct Sides<'a> {
    base: &'a Project,
    agent: &'a Project,
    user: &'a Project,
}

/// Merges the agent's draft into the user's project. Fails only when the result would
/// not be a valid project, in which case nothing should be applied.
pub fn merge(base: &Project, agent: &Project, user: &Project) -> Result<Merged, String> {
    let sides = Sides { base, agent, user };
    let mut out = user.clone();
    let mut skipped = vec![];
    project::merge_settings(sides, &mut out, &mut skipped);
    project::merge_assets(sides, &mut out, &mut skipped);
    project::merge_track_headers(sides, &mut out, &mut skipped);
    let mut applied = clips::merge_clips(sides, &mut out, &mut skipped);
    clips::resolve_overlaps(sides, &mut out, &mut applied, &mut skipped);
    project::remove_agent_tracks(sides, &mut out, &mut skipped);
    project::merge_track_order(sides, &mut out, &mut skipped);
    out.validate()?;
    let changes = changes::describe(user, &out);
    Ok(Merged {
        project: out,
        changes,
        skipped,
    })
}
