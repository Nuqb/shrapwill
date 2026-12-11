import { startImport, startRelink } from '../../../services/desktop/assistant';
import { retimeClip } from '../../../services/desktop/speed';
import { importMediaNow } from '../../../services/desktop/templates';
import { describeChanges } from '../changes';
import { bool, list, num, obj, readBool, readList, readNumber, readString, str } from './schema';
import { ToolError, type Capability } from './types';
import { applyAndDescribe, findClip } from './placement';
import { job, until } from './wait';

const json = (value: unknown) => JSON.stringify(value);

export const mediaCapabilities: Capability[] = [
  {
    name: 'import_media',
    domain: 'media',
    description:
      'Imports video, audio or image files from full paths the user gave you into the project media (it does not place them). Returns the new media ids; place them with add_clip edits. Large files take a while; progress shows in the chat.',
    schema: obj({ paths: list('Full file paths.', { type: 'string' }) }, ['paths']),
    risk: 'safe',
    run: async (ctx, input) => {
      const paths = readList<string>(input, 'paths').filter(
        (p) => typeof p === 'string' && p.trim(),
      );
      if (!paths.length) throw new ToolError('Give at least one full file path.');
      const before = await ctx.snapshot();
      const id = await startImport(paths, ctx.editor().quality, ctx.workspace);
      await job(ctx, id, 'Importing');
      const after = await until(ctx, (s) => s.project.assets.length > before.project.assets.length);
      const changes = describeChanges(before, after);
      if (!changes.addedMedia)
        throw new ToolError('No media was added. Check the paths and formats.');
      return json(changes);
    },
  },
  {
    name: 'relink_media',
    domain: 'media',
    description:
      'Points missing media (shown as missing in the overview) at a file path the user gave you.',
    schema: obj({ mediaId: str('Missing media id.'), path: str('Full path of the file.') }, [
      'mediaId',
      'path',
    ]),
    risk: 'safe',
    run: async (ctx, input) => {
      const mediaId = readString(input, 'mediaId');
      const path = readString(input, 'path');
      const id = await startRelink(mediaId, path, ctx.editor().quality, ctx.workspace);
      await job(ctx, id, 'Relinking');
      const after = await until(
        ctx,
        (s) => !s.project.assets.find((a) => a.id === mediaId)?.missing,
      );
      const asset = after.project.assets.find((a) => a.id === mediaId);
      return json({ mediaId, missing: asset?.missing ?? true });
    },
  },
  {
    name: 'replace_clip_media',
    domain: 'media',
    description:
      'Replaces one clip’s footage with a file from a full path, keeping the clip’s timing and placement (for example a template slot).',
    schema: obj({ clipId: str('Clip to change.'), path: str('Full path of the new file.') }, [
      'clipId',
      'path',
    ]),
    risk: 'safe',
    run: async (ctx, input) => {
      const clipId = readString(input, 'clipId');
      findClip((await ctx.snapshot()).project, clipId);
      ctx.progress('Importing the file');
      const path = readString(input, 'path');
      const mediaId = await importMediaNow(path, ctx.editor().quality, ctx.workspace);
      const { changes } = await applyAndDescribe(ctx, {
        type: 'replace_media',
        id: clipId,
        media_id: mediaId,
      });
      return json({ mediaId, ...changes });
    },
  },
  {
    name: 'retime_clip',
    domain: 'media',
    description:
      'Changes a clip’s speed (0.1 to 16 times), plays it backwards, or applies a speed ramp. Renders new media, so it takes a moment. With ripple, later clips move to follow the new length.',
    schema: obj(
      {
        clipId: str('Video or audio clip.'),
        rate: num('Constant speed, 1 is normal.'),
        reverse: bool('Play backwards.'),
        maintainPitch: bool('Keep the voice pitch when the speed changes (default true).'),
        points: list(
          'Speed ramp: up to 16 [position 0 to 1, speed] pairs; leave empty for a constant rate.',
          {
            type: 'array',
            items: { type: 'number' },
          },
        ),
        ripple: bool('Move later clips to follow the new length (default false).'),
      },
      ['clipId'],
    ),
    risk: 'safe',
    run: async (ctx, input) => {
      const id = readString(input, 'clipId');
      const before = await ctx.snapshot();
      findClip(before.project, id);
      ctx.progress('Changing speed');
      const options = {
        rate: readNumber(input, 'rate', 1),
        reverse: readBool(input, 'reverse', false),
        maintainPitch: readBool(input, 'maintainPitch', true),
        points: input.points === undefined ? [] : readList<number[]>(input, 'points'),
      };
      await retimeClip(id, options, readBool(input, 'ripple', false), ctx.workspace);
      const after = await until(ctx, (s) => s.revision !== before.revision);
      return json(describeChanges(before, after));
    },
  },
];
