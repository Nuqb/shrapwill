import { draftStatus } from '../../../services/desktop/agentDraft';
import { createProject } from '../../../services/desktop/assistant';
import {
  codecsFor,
  exportSettings,
  kindOfFormat,
  withFormat,
  type ExportQuality,
  type VideoCodec,
} from '../../export/exportOptions';
import { fpsOf } from '../../../types';
import {
  bool,
  int,
  obj,
  readBool,
  readNumber,
  readOptionalString,
  readString,
  str,
} from './schema';
import { ToolError, type AgentContext, type Capability } from './types';
import { job, settle } from './wait';

const json = (value: unknown) => JSON.stringify(value);
const frameRates: Record<string, { num: number; den: number }> = {
  '23.976': { num: 24000, den: 1001 },
  '24': { num: 24, den: 1 },
  '25': { num: 25, den: 1 },
  '29.97': { num: 30000, den: 1001 },
  '30': { num: 30, den: 1 },
  '50': { num: 50, den: 1 },
  '59.94': { num: 60000, den: 1001 },
  '60': { num: 60, den: 1 },
};

/**
 * Files hold the user's project, so saving, exporting or switching projects waits
 * until the user has accepted or discarded the agent's changes.
 */
async function requireReviewed() {
  const status = await draftStatus().catch(() => undefined);
  if (status?.active && status.changed)
    throw new ToolError(
      'Your changes are waiting for the user to review in Shrapwill. Ask them to accept or discard them first, then try again.',
    );
}

/** Asks the user about unsaved changes, as opening a project from the menu does. */
async function leaveCurrent(ctx: AgentContext) {
  if (!(await ctx.editor().safeToLeave()))
    throw new ToolError('The user kept the current project open.');
}

function exportRange(ctx: AgentContext, input: Record<string, unknown>): [number, number] | null {
  if (input.from === undefined && input.to === undefined) return null;
  const end = Math.max(
    0,
    ...ctx.editor().p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)),
  );
  const from = Math.round(readNumber(input, 'from', 0));
  const to = Math.round(readNumber(input, 'to', end));
  if (from < 0 || to <= from) throw new ToolError('"to" must be after "from".');
  return [from, to];
}

/** The one-frame range a still export saves: `frame`, or the playhead. */
function stillFrame(ctx: AgentContext, input: Record<string, unknown>): [number, number] {
  const editor = ctx.editor();
  const last = Math.max(
    0,
    ...editor.p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration - 1)),
  );
  const frame = Math.round(readNumber(input, 'frame', editor.frame));
  if (frame < 0 || frame > last) throw new ToolError(`"frame" must be between 0 and ${last}.`);
  return [frame, frame + 1];
}

export const fileCapabilities: Capability[] = [
  {
    name: 'save_project',
    domain: 'files',
    description:
      'Saves the project. Without a path it saves to its current file; a project that was never saved needs a full path ending in .cutline (ask the user where).',
    schema: obj({ path: str('Full path ending in .cutline; omit to save in place.') }),
    risk: 'confirm',
    summary: (input) =>
      input.path ? `Save the project as ${String(input.path)}` : 'Save the project',
    ready: requireReviewed,
    run: async (ctx, input) => {
      const path = readOptionalString(input, 'path') ?? (await ctx.snapshot()).path;
      if (!path)
        throw new ToolError('This project has not been saved yet. Ask the user for a file path.');
      if (!/\.cutline$/i.test(path)) throw new ToolError('The path must end in .cutline.');
      await ctx.editor().saveTo(path);
      return `Saved to ${path.split(/[\\/]/).pop()}.`;
    },
  },
  {
    name: 'list_recent_projects',
    domain: 'files',
    description:
      'Lists the projects the user opened recently, newest first, with their names and full paths. Use it to find a project the user names, then open it with open_project.',
    schema: obj({}),
    risk: 'safe',
    reads: true,
    run: async (ctx) => {
      const recents = ctx.editor().recents;
      if (!recents.length) return 'There are no recent projects. Ask the user for the file path.';
      return json(recents.map(({ name, path }) => ({ name, path })));
    },
  },
  {
    name: 'open_project',
    domain: 'files',
    description:
      'Opens a Shrapwill project (.cutline) from a full path. The user is asked about unsaved changes first.',
    schema: obj({ path: str('Full path of the .cutline file.') }, ['path']),
    risk: 'confirm',
    summary: (input) => `Open ${String(input.path)}`,
    ready: requireReviewed,
    run: async (ctx, input) => {
      const before = (await ctx.snapshot()).project.id;
      await ctx.editor().openPath(readString(input, 'path'));
      await settle();
      const after = await ctx.snapshot();
      if (after.project.id === before) throw new ToolError('The project was not opened.');
      return json({
        opened: after.project.name,
        note: 'Read the new project with get_project_overview.',
      });
    },
  },
  {
    name: 'new_project',
    domain: 'files',
    description:
      'Starts a new empty project. The user is asked about unsaved changes first. Common sizes: 1920×1080 (landscape), 1080×1920 (vertical), 1080×1080 (square).',
    schema: obj(
      {
        name: str('Project name.'),
        width: int('Even number of pixels, 64 to 7680 (default 1920).'),
        height: int('Even number of pixels, 64 to 7680 (default 1080).'),
        fps: str('Frame rate.', Object.keys(frameRates)),
      },
      ['name'],
    ),
    risk: 'confirm',
    summary: (input) => `Start a new project named ${String(input.name)}`,
    ready: requireReviewed,
    run: async (ctx, input) => {
      const fps = frameRates[readOptionalString(input, 'fps') ?? '30'];
      if (!fps) throw new ToolError(`fps must be one of ${Object.keys(frameRates).join(', ')}.`);
      await leaveCurrent(ctx);
      const size = {
        width: readNumber(input, 'width', 1920),
        height: readNumber(input, 'height', 1080),
      };
      const snapshot = await ctx.apply(await createProject(readString(input, 'name'), size, fps));
      const editor = ctx.editor();
      editor.setLauncher(false);
      editor.setFrame(0);
      editor.setSelected([]);
      return json({ created: snapshot.project.name, id: snapshot.project.id });
    },
  },
  {
    name: 'export_video',
    domain: 'files',
    description:
      'Exports the timeline (or a frame range) to a file at a full path and waits until it finishes. The extension chooses what is written: .mp4, .mov, .mkv or .webm video; .mp3, .m4a, .wav or .flac audio of the whole mix; .png or .jpg of one frame. Resolution is the short edge in pixels (for example 1080); omit it for the project size.',
    schema: obj(
      {
        path: str('Full path ending in a supported extension.'),
        resolution: int('Short edge in pixels: 720 or 1080. Omit for the project size.'),
        quality: str('Picture quality, or bit rate for .mp3 and .m4a.', [
          'draft',
          'balanced',
          'high',
        ]),
        codec: str('Video codec. .webm holds only vp9; .mp4 and .mov hold h264 or hevc.', [
          'h264',
          'hevc',
          'vp9',
        ]),
        gpu: bool('Encode video on the graphics card when it supports the codec.'),
        from: int('First frame of a range.'),
        to: int('End frame of a range.'),
        frame: int('For .png or .jpg: the timeline frame to save. Defaults to the playhead.'),
      },
      ['path'],
    ),
    risk: 'confirm',
    summary: (input) => `Export to ${String(input.path)}`,
    ready: requireReviewed,
    run: async (ctx, input) => {
      const path = readString(input, 'path');
      const format = path.split('.').pop()?.toLowerCase() ?? '';
      const kind = kindOfFormat(format);
      if (!kind)
        throw new ToolError(
          'The path must end in .mp4, .mov, .mkv, .webm, .mp3, .m4a, .wav, .flac, .png or .jpg.',
        );
      const editor = ctx.editor();
      const p = editor.p;
      const chosen = readOptionalString(input, 'codec') as VideoCodec | undefined;
      if (kind === 'video' && chosen && !codecsFor(format).includes(chosen))
        throw new ToolError(`.${format} files cannot hold ${chosen} video.`);
      const options = withFormat(
        {
          ...editor.exportOptions,
          kind,
          resolution: readNumber(input, 'resolution', 0),
          quality: (readOptionalString(input, 'quality') ??
            editor.exportOptions.quality) as ExportQuality,
          codec: chosen ?? 'h264',
          gpu: readBool(input, 'gpu', editor.exportOptions.gpu),
        },
        format,
      );
      const settings = exportSettings(options, p, editor.encoders);
      const frames = kind === 'image' ? stillFrame(ctx, input) : exportRange(ctx, input);
      const started = Date.now();
      const id = await editor.exportTo({ path, settings, frames });
      await job(ctx, id, 'Exporting');
      const seconds = frames ? (frames[1] - frames[0]) / fpsOf(p.fps) : undefined;
      return json({
        exported: path.split(/[\\/]/).pop(),
        ...settings,
        seconds: kind === 'image' ? undefined : seconds,
        frame: kind === 'image' ? frames?.[0] : undefined,
        tookSeconds: Math.round((Date.now() - started) / 1000),
      });
    },
  },
];
