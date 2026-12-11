// Shared helpers for tools that place new content on the timeline.
import { applyEdit } from '../../../services/desktop/assistant';
import { fpsOf, type Clip, type Project, type Snapshot } from '../../../types';
import { describeChanges } from '../changes';
import { readNumber, readOptionalString } from './schema';
import { ToolError, type AgentContext } from './types';

export function findClip(project: Project, id: string): Clip {
  const clip = project.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  if (!clip) throw new ToolError(`Clip ${id} not found. Read ids from get_project_overview.`);
  return clip;
}

/** The start frame from `start` (frames) or `seconds`, defaulting to the playhead. */
export function startFrame(ctx: AgentContext, project: Project, input: Record<string, unknown>) {
  if (input.start !== undefined) return Math.max(0, Math.round(readNumber(input, 'start')));
  if (input.seconds !== undefined)
    return Math.max(0, Math.round(readNumber(input, 'seconds') * fpsOf(project.fps)));
  return ctx.view().frame;
}

/** The given track, or the first unlocked track of the kind that is free over the range. */
export async function trackFor(
  ctx: AgentContext,
  input: Record<string, unknown>,
  kind: 'video' | 'audio',
  range: [number, number],
) {
  const chosen = readOptionalString(input, 'trackId');
  const project = (await ctx.snapshot()).project;
  if (chosen) {
    const track = project.tracks.find((t) => t.id === chosen);
    if (!track) throw new ToolError(`Track ${chosen} not found.`);
    return chosen;
  }
  const free = project.tracks.find(
    (t) =>
      t.kind === kind &&
      !t.locked &&
      t.clips.every((c) => c.start >= range[1] || c.start + c.duration <= range[0]),
  );
  if (free) return free.id;
  const after = await ctx.apply(await applyEdit({ type: 'add_track', kind }, ctx.workspace));
  const added = after.project.tracks.find((t) => !project.tracks.some((old) => old.id === t.id));
  if (!added) throw new ToolError('A new track could not be added.');
  return added.id;
}

/** Applies an edit to the agent's draft and reports what changed. */
export async function applyAndDescribe(
  ctx: AgentContext,
  operation: { type: string } & Record<string, unknown>,
  before?: Snapshot,
) {
  const start = before ?? (await ctx.snapshot());
  const after = await ctx.apply(await applyEdit(operation, ctx.workspace));
  return { after, changes: describeChanges(start, after) };
}

/** Selects newly added clips in the agent's view, as the editor does after adding. */
export function showAdded(ctx: AgentContext, changes: Record<string, unknown>) {
  const added = changes.addedClips;
  const rows = Array.isArray(added)
    ? added
    : (added as { first?: { id: string }[] } | undefined)?.first;
  const ids = (rows ?? []).map((row: { id: string }) => row.id);
  if (ids.length) ctx.setView({ selected: ids, selectedTracks: [] });
}
