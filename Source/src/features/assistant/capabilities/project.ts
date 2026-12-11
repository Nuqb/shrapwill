import { manualTopic, manualTopics } from '../manual';
import { clipDetails, projectOverview, type EditorView } from '../summarize';
import { int, obj, readNumber, readOptionalString, readString, str } from './schema';
import { ToolError, type AgentContext, type Capability } from './types';

const json = (value: unknown) => JSON.stringify(value);

/**
 * The agent's draft with its own selection and playhead. Saved state and history are
 * the user's project's, since the draft is never saved or undone on its own.
 */
export async function agentView(ctx: AgentContext): Promise<EditorView> {
  const draft = await ctx.snapshot();
  const user = ctx.editor().ref.current.snap;
  const snap = { ...draft, dirty: user.dirty, canUndo: user.canUndo, canRedo: user.canRedo };
  return { snap, ...ctx.view(), playing: false };
}

export const projectCapabilities: Capability[] = [
  {
    name: 'get_project_overview',
    domain: 'project',
    description:
      'Returns the open project: settings, frame rate, tracks (top to bottom) with their clips (ids, frames, seconds, text, changed properties), media, selection, playhead and unsaved state. Call it before acting and again to check your work. For long projects pass trackId and a frame range.',
    schema: obj({
      trackId: str('Only this track.'),
      from: int('Only clips that end after this frame.'),
      to: int('Only clips that start before this frame.'),
    }),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const view = await agentView(ctx);
      return json(
        projectOverview(view, {
          trackId: readOptionalString(input, 'trackId'),
          from: input.from === undefined ? undefined : readNumber(input, 'from'),
          to: input.to === undefined ? undefined : readNumber(input, 'to'),
        }),
      );
    },
  },
  {
    name: 'get_clip',
    domain: 'project',
    description:
      'Returns one clip in full: timing, track, media, every property that differs from a new clip, title text and formatting, and transition. Read a clip before changing its title or properties.',
    schema: obj({ id: str('Clip id from the overview.') }, ['id']),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const details = clipDetails(await ctx.snapshot(), readString(input, 'id'));
      if (!details) throw new ToolError('Clip not found. Read ids from get_project_overview.');
      return json(details);
    },
  },
  {
    name: 'read_manual',
    domain: 'project',
    description:
      'Reads a topic of the Shrapwill manual written for you: how the editor works, edits, titles and captions, colour and effects, audio, media and export, step-by-step workflows and limits. Read the relevant topic before an unfamiliar task.',
    schema: obj(
      {
        topic: str(
          'Topic id.',
          manualTopics.map((topic) => topic.id),
        ),
      },
      ['topic'],
    ),
    risk: 'safe',
    reads: true,
    run: async (_ctx, input) => {
      const topic = manualTopic(readString(input, 'topic'));
      if (!topic)
        throw new ToolError(
          `Unknown topic. Choose one of: ${manualTopics.map((t) => t.id).join(', ')}.`,
        );
      return topic.text;
    },
  },
  {
    name: 'describe_edit',
    domain: 'project',
    description:
      'Returns the fields, units and a working example of one edit type for apply_edits. Pass no type to list every edit with a one-line summary.',
    schema: obj({ type: str('Edit type, such as split or add_track.') }),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const { edits } = await ctx.reference();
      const type = readOptionalString(input, 'type');
      if (!type) return edits.map((edit) => `${edit.name}: ${edit.summary}`).join('\n');
      const doc = edits.find((edit) => edit.name === type);
      if (!doc)
        throw new ToolError(`Unknown edit type. Known: ${edits.map((e) => e.name).join(', ')}.`);
      return json(doc);
    },
  },
  {
    name: 'describe_properties',
    domain: 'project',
    description:
      'Explains clip properties for update_clip_properties: meaning, units and allowed range. Pass a search word (such as "opacity", "audio", "grade", "blend") or nothing for the full list.',
    schema: obj({ search: str('Word to look for in property names and descriptions.') }),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const { properties } = await ctx.reference();
      const search = readOptionalString(input, 'search')?.toLowerCase();
      const found = search
        ? properties.filter((p) => `${p.key} ${p.doc}`.toLowerCase().includes(search))
        : properties;
      if (!found.length)
        return 'No property matches. Call again without a search to list them all.';
      return found.map((p) => `${p.key}: ${p.doc}`).join('\n');
    },
  },
];
