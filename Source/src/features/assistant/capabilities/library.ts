import { addTitleEdit } from '../../../app/actions/media';
import { videoEffectEdit } from '../../../app/actions/videoEffects';
import { addContentMedia, loadContentLibrary } from '../../../services/desktop/contentLibrary';
import { importSticker } from '../../../services/desktop/stickers';
import { prepareTemplate } from '../../../services/desktop/templates';
import { retimeClip } from '../../../services/desktop/speed';
import { applyAssistantEdits, preparePreview } from '../../../services/desktop/assistant';
import { fpsOf } from '../../../types';
import {
  catalogItem,
  catalogKinds,
  filterPresets,
  searchCatalog,
  videoEffects,
  type CatalogKind,
} from '../catalog';
import { describeChanges } from '../changes';
import {
  int,
  list,
  num,
  obj,
  readList,
  readNumber,
  readOptionalString,
  readString,
  str,
} from './schema';
import { ToolError, type AgentContext, type Capability } from './types';
import { applyAndDescribe, findClip, showAdded, startFrame, trackFor } from './placement';

const json = (value: unknown) => JSON.stringify(value);
const placement = {
  start: int('Timeline frame to start at. Defaults to the playhead.'),
  seconds: num('Start time in seconds, instead of start.'),
  trackId: str('Track to place it on. Defaults to a free track.'),
};

/** Applies a clip look (filter or video effect) to each listed clip in one batch. */
async function applyLook(
  ctx: AgentContext,
  ids: string[],
  props: (clip: ReturnType<typeof findClip>) => Record<string, unknown>,
) {
  const before = await ctx.snapshot();
  const edits = ids.map((id) => ({
    type: 'properties',
    id,
    props: props(findClip(before.project, id)),
  }));
  const result = await applyAssistantEdits(edits, ctx.workspace);
  const after = await ctx.apply(result.snapshot);
  if (result.failure)
    throw new ToolError(`${ids[result.failure.index]}: ${result.failure.message}`);
  return json({ applied: result.applied, ...describeChanges(before, after) });
}

export const libraryCapabilities: Capability[] = [
  {
    name: 'search_catalog',
    domain: 'library',
    description:
      'Searches a Shrapwill library by words in names and categories: transitions, filters, video_effects, titles, stickers, templates, music, sound_effects, elements, backgrounds or animations (motion presets for the animation property). Returns ids to pass to the matching tool. An empty query lists the first items.',
    schema: obj(
      {
        kind: str('Library to search.', catalogKinds),
        query: str('Words to look for, such as "glitch" or "lower third".'),
        limit: int('Most items to return (default 40, at most 200).'),
      },
      ['kind'],
    ),
    risk: 'safe',
    reads: true,
    run: async (_ctx, input) => {
      const kind = readString(input, 'kind') as CatalogKind;
      if (!catalogKinds.includes(kind))
        throw new ToolError(`kind must be one of ${catalogKinds.join(', ')}.`);
      const limit = Math.min(200, Math.max(1, readNumber(input, 'limit', 40)));
      return json(await searchCatalog(kind, readOptionalString(input, 'query'), limit));
    },
  },
  {
    name: 'apply_transition',
    domain: 'library',
    description:
      'Sets the transition into a video clip from the clip before it on the same track. Use kind "none" to remove it. The length is shortened automatically when the clips are too short; the reply gives the actual length.',
    schema: obj(
      {
        clipId: str('The incoming (later) clip.'),
        kind: str('Transition id from search_catalog transitions, or "none".'),
        seconds: num('Length in seconds (default from the library, usually 2).'),
      },
      ['clipId', 'kind'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const id = readString(input, 'clipId');
      const kind = readString(input, 'kind');
      if (kind !== 'none' && !(await catalogItem('transitions', kind)))
        throw new ToolError('Unknown transition. Find ids with search_catalog kind transitions.');
      const project = (await ctx.snapshot()).project;
      const seconds = readNumber(input, 'seconds', ctx.editor().presetTuning.transitionSeconds);
      const frames = Math.max(1, Math.round(seconds * fpsOf(project.fps)));
      const { after } = await applyAndDescribe(ctx, { type: 'set_transition', id, kind, frames });
      return json({ clip: id, transition: findClip(after.project, id).transition });
    },
  },
  {
    name: 'apply_filter',
    domain: 'library',
    description:
      'Applies a colour filter (look) from the library to video or image clips, replacing their current filter. Strength is 0 to 1.',
    schema: obj(
      {
        clipIds: list('Clips to change.', { type: 'string' }),
        filter: str('Filter id from search_catalog filters.'),
        strength: num('0 to 1 (default 0.6).'),
      },
      ['clipIds', 'filter'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const name = readString(input, 'filter');
      const effect = filterPresets.find(
        (f) => f.name === name || f.name.toLowerCase() === name.toLowerCase(),
      );
      if (!effect)
        throw new ToolError('Unknown filter. Find ids with search_catalog kind filters.');
      const strength = readNumber(input, 'strength', ctx.editor().presetTuning.filterStrength);
      const {
        brightness,
        contrast,
        saturation,
        warmth,
        tint,
        sepia,
        invert,
        posterize,
        originalFilter,
      } = effect;
      return applyLook(ctx, readList<string>(input, 'clipIds'), (clip) => ({
        ...clip.props,
        ...{
          brightness,
          contrast,
          saturation,
          warmth,
          tint,
          sepia,
          invert,
          posterize,
          originalFilter,
        },
        filterStrength: strength,
      }));
    },
  },
  {
    name: 'apply_video_effect',
    domain: 'library',
    description:
      'Applies a video effect from the library (glitch, shake, blur, distortion and more) to video or image clips, replacing their current video effect. Use "None" to remove it. Strength is 0 to 1.',
    schema: obj(
      {
        clipIds: list('Clips to change.', { type: 'string' }),
        effect: str('Effect id from search_catalog video_effects.'),
        strength: num('0 to 1 (default 1).'),
      },
      ['clipIds', 'effect'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const name = readString(input, 'effect');
      const effect = videoEffects.find(
        (e) => e.name === name || e.name.toLowerCase() === name.toLowerCase(),
      );
      if (!effect)
        throw new ToolError('Unknown effect. Find ids with search_catalog kind video_effects.');
      const strength = readNumber(input, 'strength', ctx.editor().presetTuning.effectStrength);
      return applyLook(
        ctx,
        readList<string>(input, 'clipIds'),
        (clip) => videoEffectEdit(clip, effect, strength).props,
      );
    },
  },
  {
    name: 'add_effect_layer',
    domain: 'library',
    description:
      'Adds an effect clip that applies a filter or video effect to everything below it on the timeline, for a set time. Only library items with a "layer" value can be layers.',
    schema: obj(
      {
        kind: str('Library the item comes from.', ['filters', 'video_effects']),
        id: str('Item id from search_catalog.'),
        ...placement,
      },
      ['kind', 'id'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const kind = readString(input, 'kind') as CatalogKind;
      const item = await catalogItem(kind, readString(input, 'id'));
      if (!item?.layer)
        throw new ToolError(
          'This item cannot be an effect layer; choose one with a "layer" value.',
        );
      const project = (await ctx.snapshot()).project;
      const operation = {
        type: 'add_effect_layer',
        effect: String(item.layer),
        name: item.name,
        track_id: readOptionalString(input, 'trackId') ?? '',
        start: startFrame(ctx, project, input),
      };
      const { changes } = await applyAndDescribe(ctx, operation);
      showAdded(ctx, changes);
      return json(changes);
    },
  },
  {
    name: 'add_title',
    domain: 'library',
    description:
      'Adds a title from the library (built-in, the user’s saved titles, or layered "pack:" titles) and optionally sets its text. An empty or missing trackId uses a free text track. Change formatting afterwards with set_title or set_title_slot edits.',
    schema: obj(
      {
        style: str('Title id from search_catalog titles.'),
        text: str('Text to show.'),
        ...placement,
      },
      ['style'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const before = await ctx.snapshot();
      const start = startFrame(ctx, before.project, input);
      const operation = await addTitleEdit(
        readString(input, 'style'),
        readOptionalString(input, 'trackId') ?? '',
        start,
      );
      if (!operation)
        throw new ToolError('This title is not available. Find ids with search_catalog titles.');
      const { after, changes } = await applyAndDescribe(ctx, operation as never, before);
      showAdded(ctx, changes);
      const text = readOptionalString(input, 'text');
      const added = (changes.addedClips as { id: string }[] | undefined)?.[0];
      if (!text || !added) return json(changes);
      const clip = findClip(after.project, added.id);
      if (!clip.title || clip.title.template)
        return json({
          ...changes,
          note: 'Layered title: set its text with set_title_slot edits (slot ids from get_clip).',
        });
      await applyAndDescribe(ctx, {
        type: 'set_title',
        id: clip.id,
        title: { ...clip.title, text },
      });
      return json({ ...changes, text });
    },
  },
  {
    name: 'add_sticker',
    domain: 'library',
    description:
      'Imports a library sticker into the project and places it on a Stickers track (or the given track).',
    schema: obj({ id: str('Sticker id from search_catalog stickers.'), ...placement }, ['id']),
    risk: 'safe',
    run: async (ctx, input) => {
      const before = await ctx.snapshot();
      const quality = ctx.editor().quality;
      const mediaId = await importSticker(readString(input, 'id'), quality, ctx.workspace);
      const operation = {
        type: 'add_sticker',
        media_id: mediaId,
        track_id: readOptionalString(input, 'trackId') ?? '',
        start: startFrame(ctx, before.project, input),
      };
      const { changes } = await applyAndDescribe(ctx, operation, before);
      showAdded(ctx, changes);
      return json(changes);
    },
  },
  {
    name: 'insert_template',
    domain: 'library',
    description:
      'Inserts a split-screen or layout template as new tracks at a frame. Its media slots hold placeholder footage; replace each with replace_media edits or replace_clip_media.',
    schema: obj(
      {
        id: str('Template id from search_catalog templates.'),
        start: placement.start,
        seconds: placement.seconds,
      },
      ['id'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const before = await ctx.snapshot();
      const start = startFrame(ctx, before.project, input);
      const { retimes, ...template } = await prepareTemplate(readString(input, 'id'));
      await applyAndDescribe(ctx, { type: 'insert_template', start, ...template }, before);
      const speed = { rate: 1, reverse: false, maintainPitch: true };
      for (const { clipId, points } of retimes)
        await retimeClip(clipId, { ...speed, points }, false, ctx.workspace);
      const mediaIds = template.assets.map((a) => a.id);
      if (mediaIds.length)
        void preparePreview(ctx.editor().quality, mediaIds, ctx.workspace).catch(() => {});
      const changes = describeChanges(before, await ctx.snapshot());
      showAdded(ctx, changes);
      return json(changes);
    },
  },
  {
    name: 'add_library_media',
    domain: 'library',
    description:
      'Adds bundled music, a sound effect, an element or a background from the library to the project and places it on the timeline.',
    schema: obj(
      {
        id: str('Item id from search_catalog music, sound_effects, elements or backgrounds.'),
        ...placement,
      },
      ['id'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const id = readString(input, 'id');
      const entry = (await loadContentLibrary()).entries.find((e) => e.id === id);
      if (!entry || entry.unavailable)
        throw new ToolError('Library item not found or unavailable.');
      const before = await ctx.snapshot();
      const quality = ctx.editor().quality;
      const { assetId, snapshot } = await addContentMedia(entry, quality, ctx.workspace);
      const added = await ctx.apply(snapshot);
      const start = startFrame(ctx, added.project, input);
      const frames = Math.max(1, Math.round(entry.duration * fpsOf(added.project.fps)));
      const trackId = await trackFor(ctx, input, entry.kind === 'audio' ? 'audio' : 'video', [
        start,
        start + frames,
      ]);
      const { changes } = await applyAndDescribe(
        ctx,
        { type: 'add_clip', media_id: assetId, track_id: trackId, start },
        before,
      );
      showAdded(ctx, changes);
      return json(changes);
    },
  },
];
