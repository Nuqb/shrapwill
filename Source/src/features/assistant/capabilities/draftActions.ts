// The editor commands run_action offers, carried out on the agent's draft with the
// agent's own selection and playhead. Each mirrors its keyboard command in
// `app/commands`, so the agent and the user get the same result.
import { rightPiecesAfterSplit } from '../../../app/session/splitSelection';
import { applyEdit, clipboardEdit } from '../../../services/desktop/assistant';
import { durationOf, fpsOf, type Project, type Snapshot } from '../../../types';
import { ToolError, type AgentContext, type AgentView } from './types';

type Operation = { type: string } & Record<string, unknown>;
type Step = (ctx: AgentContext, project: Project, view: AgentView) => Promise<void> | void;

const edit = async (ctx: AgentContext, operation: Operation) =>
  ctx.apply(await applyEdit(operation, ctx.workspace));

/** Clips under the playhead on unlocked tracks. */
const underPlayhead = (project: Project, frame: number) =>
  project.tracks
    .filter((t) => !t.locked)
    .flatMap((t) => t.clips)
    .filter((c) => frame > c.start && frame < c.start + c.duration)
    .map((c) => c.id);

async function clipboard(ctx: AgentContext, direction: string) {
  const { selected, selectedTracks, frame } = ctx.view();
  const targetTrack =
    direction === 'paste' && selectedTracks.length === 1 ? selectedTracks[0] : null;
  const result = await clipboardEdit(
    { direction, ids: selected, frame, targetTrack },
    ctx.workspace,
  );
  await ctx.apply(result.snapshot);
  if (direction !== 'copy') ctx.setView({ selected: result.selected, selectedTracks: [] });
}

async function split(ctx: AgentContext, project: Project, view: AgentView, right: boolean) {
  const ids = view.selected.length ? view.selected : underPlayhead(project, view.frame);
  if (!ids.length) throw new ToolError('Select clips or put the playhead inside one to split.');
  const before = await ctx.snapshot();
  const after: Snapshot = await edit(ctx, { type: 'split', ids, frame: view.frame });
  if (right) ctx.setView({ selected: rightPiecesAfterSplit(before, after, ids, view.frame) });
}

async function trim(
  ctx: AgentContext,
  project: Project,
  view: AgentView,
  edge: string,
  ripple: boolean,
) {
  const under = underPlayhead(project, view.frame);
  const chosen = under.filter((id) => view.selected.includes(id));
  const ids = chosen.length ? chosen : under;
  if (!ids.length) throw new ToolError('Put the playhead inside a clip to trim.');
  await edit(ctx, { type: 'trim_to_playhead', ids, edge, frame: view.frame, ripple });
}

async function remove(ctx: AgentContext, view: AgentView, ripple: boolean) {
  if (view.selectedTracks.length)
    return void (await edit(ctx, { type: 'delete_tracks', ids: view.selectedTracks }));
  if (!view.selected.length) throw new ToolError('Select clips or tracks to delete.');
  await edit(ctx, { type: 'delete', ids: view.selected, ripple });
  ctx.setView({ selected: [] });
}

async function toggleTrack(
  ctx: AgentContext,
  project: Project,
  view: AgentView,
  key: 'muted' | 'locked',
) {
  const track =
    project.tracks.find((t) => view.selectedTracks.includes(t.id)) ??
    project.tracks.find((t) => t.clips.some((c) => view.selected.includes(c.id)));
  if (!track) throw new ToolError('Select a track or a clip on it first.');
  await edit(ctx, { type: 'set_track', id: track.id, [key]: !track[key] });
}

/** Moves the agent's playhead, kept inside the timeline as the editor does. */
function seek(ctx: AgentContext, project: Project, frame: number) {
  ctx.setView({ frame: Math.min(Math.max(0, durationOf(project) - 1), Math.max(0, frame)) });
}

function seekCut(ctx: AgentContext, project: Project, view: AgentView, next: boolean) {
  const edges = [
    0,
    ...project.tracks.flatMap((t) => t.clips.flatMap((c) => [c.start, c.start + c.duration])),
  ].sort((a, b) => a - b);
  const point = next
    ? edges.find((n) => n > view.frame)
    : edges.filter((n) => n < view.frame).at(-1);
  if (point !== undefined) seek(ctx, project, point);
}

const second = (project: Project) => Math.round(fpsOf(project.fps));
const unlocked = (project: Project) => project.tracks.filter((t) => !t.locked);

const steps = {
  copy: (ctx) => clipboard(ctx, 'copy'),
  cut: (ctx) => clipboard(ctx, 'cut'),
  paste: (ctx) => clipboard(ctx, 'paste'),
  duplicate: (ctx) => clipboard(ctx, 'duplicate'),
  select_all: (ctx, project, view) =>
    view.selectedTracks.length
      ? ctx.setView({ selectedTracks: unlocked(project).map((t) => t.id) })
      : ctx.setView({ selected: unlocked(project).flatMap((t) => t.clips.map((c) => c.id)) }),
  deselect: (ctx) => ctx.setView({ selected: [] }),
  split: (ctx, project, view) => split(ctx, project, view, false),
  split_select_right: (ctx, project, view) => split(ctx, project, view, true),
  delete: (ctx, _project, view) => remove(ctx, view, false),
  ripple_delete: (ctx, _project, view) => remove(ctx, view, true),
  trim_start: (ctx, project, view) => trim(ctx, project, view, 'left', false),
  trim_end: (ctx, project, view) => trim(ctx, project, view, 'right', false),
  ripple_trim_start: (ctx, project, view) => trim(ctx, project, view, 'left', true),
  ripple_trim_end: (ctx, project, view) => trim(ctx, project, view, 'right', true),
  detach_audio: async (ctx, _project, view) => {
    if (!view.selected[0]) throw new ToolError('Select the clip to detach audio from.');
    await edit(ctx, { type: 'detach_audio', id: view.selected[0] });
  },
  auto_ripple: (ctx, project) =>
    edit(ctx, { type: 'set_auto_ripple', enabled: !project.autoRipple }).then(() => {}),
  connected_clips: (ctx, project) =>
    edit(ctx, { type: 'set_connected_clips', enabled: !project.connectedClips }).then(() => {}),
  magnetic_timeline: (ctx, project) =>
    edit(ctx, { type: 'set_magnetic_timeline', enabled: !project.magneticTimeline }).then(() => {}),
  add_video_track: (ctx) => edit(ctx, { type: 'add_track', kind: 'video' }).then(() => {}),
  add_audio_track: (ctx) => edit(ctx, { type: 'add_track', kind: 'audio' }).then(() => {}),
  mute_track: (ctx, project, view) => toggleTrack(ctx, project, view, 'muted'),
  lock_track: (ctx, project, view) => toggleTrack(ctx, project, view, 'locked'),
  previous_frame: (ctx, project, view) => seek(ctx, project, view.frame - 1),
  next_frame: (ctx, project, view) => seek(ctx, project, view.frame + 1),
  previous_second: (ctx, project, view) => seek(ctx, project, view.frame - second(project)),
  next_second: (ctx, project, view) => seek(ctx, project, view.frame + second(project)),
  start: (ctx, project) => seek(ctx, project, 0),
  end: (ctx, project) => seek(ctx, project, durationOf(project) - 1),
  previous_cut: (ctx, project, view) => seekCut(ctx, project, view, false),
  next_cut: (ctx, project, view) => seekCut(ctx, project, view, true),
} satisfies Record<string, Step>;

export type DraftAction = keyof typeof steps;
export const draftActions = Object.keys(steps) as DraftAction[];

/** Runs one editor command on the agent's draft. */
export async function runDraftAction(ctx: AgentContext, action: DraftAction) {
  const project = (await ctx.snapshot()).project;
  await steps[action](ctx, project, ctx.view());
}
