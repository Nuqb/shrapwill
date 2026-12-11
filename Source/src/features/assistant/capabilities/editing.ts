import { applyAssistantEdits, patchClipProperties } from '../../../services/desktop/assistant';
import { commands, type ActionId } from '../../../shortcuts';
import { describeChanges } from '../changes';
import { runnableActions } from '../coverage';
import {
  anyObject,
  int,
  list,
  obj,
  readList,
  readNumber,
  readObject,
  readString,
  str,
} from './schema';
import { ToolError, type AgentContext, type Capability } from './types';
import { draftActions, runDraftAction, type DraftAction } from './draftActions';

const isDraftAction = (id: ActionId): id is ActionId & DraftAction =>
  (draftActions as string[]).includes(id);

const json = (value: unknown) => JSON.stringify(value);

/** Sets the agent's selection and playhead before an action that works on them. */
async function prepare(ctx: AgentContext, input: Record<string, unknown>) {
  const clips = input.clipIds === undefined ? undefined : readList<string>(input, 'clipIds');
  const tracks = input.trackIds === undefined ? undefined : readList<string>(input, 'trackIds');
  const project = (await ctx.snapshot()).project;
  const clipIds = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const unknown = [
    ...(clips ?? []).filter((id) => !clipIds.has(id)),
    ...(tracks ?? []).filter((id) => !project.tracks.some((t) => t.id === id)),
  ];
  if (unknown.length) throw new ToolError(`Unknown ids: ${unknown.join(', ')}.`);
  // Selecting clips clears selected tracks and the other way round, as in the editor.
  if (clips) ctx.setView({ selected: clips, selectedTracks: [] });
  if (tracks) ctx.setView({ selectedTracks: tracks, selected: [] });
  if (input.frame !== undefined)
    ctx.setView({ frame: Math.max(0, Math.round(readNumber(input, 'frame'))) });
}

const actionList = runnableActions.map((id) => `${id} (${commands[id].name})`).join(', ');

export const editingCapabilities: Capability[] = [
  {
    name: 'apply_edits',
    domain: 'editing',
    description:
      'Applies project edits in order (cut, move, trim, delete, add clips, tracks, titles, captions, transitions, project settings and more). Each edit is validated; the first failure stops the list and its reason is returned, with earlier edits kept. Returns the added, removed and changed clips with their new ids. Call describe_edit for an edit type before its first use.',
    schema: obj(
      {
        edits: list('Edits, each an object with "type" and that edit’s fields.', {
          type: 'object',
        }),
      },
      ['edits'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const edits = readList(input, 'edits');
      const before = await ctx.snapshot();
      const result = await applyAssistantEdits(edits, ctx.workspace);
      const after = await ctx.apply(result.snapshot);
      const changes = describeChanges(before, after);
      if (!result.failure) return json({ applied: result.applied, ...changes });
      const { index, message } = result.failure;
      throw new ToolError(
        json({
          applied: result.applied,
          failedEdit: index,
          error: message,
          note: 'Edits before the failed one were applied.',
          ...changes,
        }),
      );
    },
  },
  {
    name: 'update_clip_properties',
    domain: 'editing',
    description:
      'Changes only the named properties of one clip: position, scale, rotation, opacity, crop, colour, effects, blend mode, speed-independent audio settings, animations and more. Nested objects merge (for example {"audio":{"volume":0.5}}); null resets a field to its default. Call describe_properties for names and ranges.',
    schema: obj(
      {
        id: str('Clip id.'),
        patch: anyObject('Properties to change, in the same shape get_clip shows.'),
      },
      ['id', 'patch'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const id = readString(input, 'id');
      const before = await ctx.snapshot();
      const patch = readObject(input, 'patch');
      const after = await ctx.apply(await patchClipProperties(id, patch, ctx.workspace));
      return json({ updated: id, ...describeChanges(before, after) });
    },
  },
  {
    name: 'run_action',
    domain: 'editing',
    description: `Runs an editor command as its keyboard shortcut does, on your selection and playhead (set them here or with select). Optionally selects clips or tracks and moves the playhead first, since many commands act on the selection at the playhead. Available: ${actionList}.`,
    schema: obj(
      {
        action: str('Command id.', runnableActions),
        clipIds: list('Select these clips first.', { type: 'string' }),
        trackIds: list('Select these tracks first (for track commands).', { type: 'string' }),
        frame: int('Move the playhead here first.'),
      },
      ['action'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const action = readString(input, 'action') as ActionId;
      if (!runnableActions.includes(action) || !isDraftAction(action))
        throw new ToolError(`Not available. Choose one of: ${runnableActions.join(', ')}.`);
      await prepare(ctx, input);
      const before = await ctx.snapshot();
      await runDraftAction(ctx, action);
      const after = await ctx.snapshot();
      const view = ctx.view();
      return json({
        ran: action,
        ...describeChanges(before, after),
        selectedClips: view.selected,
        playhead: view.frame,
      });
    },
  },
  {
    name: 'select',
    domain: 'editing',
    description:
      'Sets your own selection and playhead, which run_action and placement tools use. It does not change what the user has selected. Selecting clips clears the track selection and the other way round.',
    schema: obj({
      clipIds: list('Clip ids to select.', { type: 'string' }),
      trackIds: list('Track ids to select.', { type: 'string' }),
      frame: int('Playhead frame.'),
    }),
    risk: 'safe',
    run: async (ctx, input) => {
      await prepare(ctx, input);
      const view = ctx.view();
      return json({
        selectedClips: view.selected,
        selectedTracks: view.selectedTracks,
        playhead: view.frame,
      });
    },
  },
];
