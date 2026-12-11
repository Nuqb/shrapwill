import { measureLoudness } from '../../../services/desktop/audio';
import { fpsOf, type Clip, type MediaAsset } from '../../../types';
import { trackAudioClips } from '../../audio/settings';
import { list, num, obj, readList, readNumber, readString } from './schema';
import { ToolError, type Capability } from './types';
import { applyAndDescribe, findClip } from './placement';

const json = (value: unknown) => JSON.stringify(value);
const round = (value: number) => Math.round(value * 100) / 100;

/** Quiet stretches of a clip, as timeline frame ranges, from the media's waveform peaks. */
export function silences(
  clip: Clip,
  asset: MediaAsset,
  { fps, threshold, minSeconds }: { fps: number; threshold: number; minSeconds: number },
) {
  const peaks = asset.waveform;
  if (!peaks.length || asset.duration <= 0) return [];
  const perSecond = peaks.length / asset.duration;
  const limit = 10 ** (threshold / 20);
  const ranges: [number, number][] = [];
  let quietFrom: number | null = null;
  for (let frame = 0; frame <= clip.duration; frame++) {
    const source = clip.sourceIn + frame / fps;
    const from = Math.floor(source * perSecond);
    const to = Math.max(from + 1, Math.ceil((source + 1 / fps) * perSecond));
    let peak = 0;
    for (let i = from; i < Math.min(to, peaks.length); i++)
      peak = Math.max(peak, Math.abs(peaks[i]));
    const quiet = frame < clip.duration && peak < limit;
    if (quiet && quietFrom === null) quietFrom = frame;
    if (!quiet && quietFrom !== null) {
      if ((frame - quietFrom) / fps >= minSeconds)
        ranges.push([clip.start + quietFrom, clip.start + frame]);
      quietFrom = null;
    }
  }
  return ranges;
}

export const audioCapabilities: Capability[] = [
  {
    name: 'level_audio',
    domain: 'audio',
    description:
      'Evens out loudness: measures every clip with sound on the given tracks (or the given clips) and adds volume changes that bring loud and quiet passages toward a shared level. One measurement can take a while for long clips.',
    schema: obj({
      trackIds: list('Tracks whose clips to level.', { type: 'string' }),
      clipIds: list('Or these clips.', { type: 'string' }),
    }),
    risk: 'safe',
    run: async (ctx, input) => {
      const project = (await ctx.snapshot()).project;
      const clips =
        input.clipIds !== undefined
          ? readList<string>(input, 'clipIds').map((id) => findClip(project, id))
          : trackAudioClips(
              project,
              input.trackIds === undefined
                ? project.tracks.map((t) => t.id)
                : readList<string>(input, 'trackIds'),
            );
      if (!clips.length) throw new ToolError('No clips with sound to level.');
      ctx.progress('Measuring loudness');
      const report = await measureLoudness(
        clips.map((c) => c.id),
        ctx.workspace,
      );
      const levels = report.clips
        .filter((c) => c.typical !== null)
        .map((c) => ({ id: c.id, keys: c.keys }));
      if (!levels.length) return json({ leveled: 0, note: 'Every clip is silent.' });
      await applyAndDescribe(ctx, { type: 'level_clips_audio', levels });
      return json({
        targetLufs: report.target,
        leveled: levels.length,
        changed: levels.filter((l) => l.keys.length).length,
      });
    },
  },
  {
    name: 'find_silences',
    domain: 'audio',
    description:
      'Finds quiet stretches in clips from their waveforms, as timeline frame ranges, for cutting pauses or dead air. Use the split and delete edits (ripple) on the ranges afterwards, working from the end of the timeline backwards so earlier frames stay valid.',
    schema: obj(
      {
        clipIds: list('Clips with sound to scan.', { type: 'string' }),
        thresholdDb: num('Below this peak level counts as silence (default -40).'),
        minSeconds: num('Shortest silence to report (default 0.5).'),
      },
      ['clipIds'],
    ),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const project = (await ctx.snapshot()).project;
      const fps = fpsOf(project.fps);
      const threshold = readNumber(input, 'thresholdDb', -40);
      const minSeconds = readNumber(input, 'minSeconds', 0.5);
      const found = readList<string>(input, 'clipIds').map((id) => {
        const clip = findClip(project, readString({ id }, 'id'));
        const asset = project.assets.find((a) => a.id === clip.mediaId);
        if (!asset?.hasAudio) return { clipId: id, note: 'No sound.' };
        if (!asset.waveform.length)
          return { clipId: id, note: 'The waveform is still being prepared; try again shortly.' };
        const ranges = silences(clip, asset, { fps, threshold, minSeconds });
        return {
          clipId: id,
          silences: ranges.map(([a, b]) => ({ from: a, to: b, seconds: round((b - a) / fps) })),
        };
      });
      return json(found);
    },
  },
];
