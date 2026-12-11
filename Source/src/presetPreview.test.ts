import { previewPhotoIndex } from './features/library/art/photoSelection';
import {
  artworkBackdrop,
  artworkFrame,
  effectSamplePath,
  effectPhotoPath,
  effectPhotoUrl,
} from './features/library/art/effectPhotos';
import effectPhotos from './features/library/art/effect-photo-catalog.json';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import {
  previewFilter,
  previewVideoEffect,
  previewTransition,
  selectedPresetPlan,
  applyPreviewPreset,
} from './app/actions/presetPreview';
import { previewTitle } from './app/actions/titlePreview';
import type { ActionContext } from './app/actions/types';
import {
  defaults,
  emptySnapshot,
  type Clip,
  type PreviewSource,
  type RenderPlan,
  type Edit,
} from './types';
import { filterPresets } from './features/library/presets';
import {
  effectReferenceCategory,
  videoEffects,
  videoEffectCategories,
} from './features/library/videoEffects';
import { playbackPosition } from './features/preview/playbackClock';
import { playbackCandidates } from './features/preview/playbackIndex';
import { updatePresetTuning, tunePreviewPlan } from './app/actions/presetTuning';
import { hoverFrame } from './features/library/art/timing';
import { gradeColor } from './features/preview/color';

vi.mock('./services/desktop/client', () => ({ call: vi.fn() }));
import { call } from './services/desktop/client';
const plan: RenderPlan = {
  width: 1920,
  height: 1080,
  fps: { num: 30, den: 1 },
  duration: 150,
  clips: [],
};
const clip: Clip = {
  id: 'clip',
  name: 'Selected shot',
  mediaId: 'media',
  start: 90,
  duration: 240,
  sourceIn: 1,
  props: { ...defaults, warmth: 0.3, shake: 0.025, scale: 0.8 },
  title: null,
  transition: { kind: 'fade', frames: 15 },
  link: null,
  audioEnabled: true,
};
function context(selected = false) {
  let source: PreviewSource | null = null;
  const ctx = {
    p: emptySnapshot().project,
    presetTuning: { transitionSeconds: 2, filterStrength: 0.6, effectStrength: 0.6 },
    setPresetTuning: vi.fn((next) => {
      ctx.presetTuning = next;
    }),
    render: selected
      ? {
          ...plan,
          clips: [
            {
              clip,
              trackId: 'video',
              kind: 'video',
              source: 'prepared.mp4',
              width: 1920,
              height: 1080,
              audible: true,
              previewReady: true,
            },
          ],
        }
      : null,
    selectedClip: selected ? clip : null,
    selectedTrack: { kind: 'video', locked: false },
    setSource: (
      next: PreviewSource | null | ((s: PreviewSource | null) => PreviewSource | null),
    ) => {
      source = typeof next === 'function' ? next(source) : next;
      ctx.source = source;
    },
    source: null as PreviewSource | null,
    setPlaying: vi.fn(),
    setTitlePreset: vi.fn(),
    setFrame: vi.fn(),
    notify: vi.fn(),
    edit: vi.fn(async (_edit: Edit) => undefined),
  };
  return { ctx: ctx as unknown as ActionContext, current: () => source };
}
beforeEach(() => vi.mocked(call).mockReset());
describe('sample preset previews', () => {
  it('shares the active category photo across its cards and keeps category photos distinct', () => {
    const photos = Object.values(effectPhotos);
    expect(new Set(photos).size).toBe(photos.length);
    for (const name of ['All', ...videoEffectCategories.map((group) => group.name)]) {
      expect(Object.hasOwn(effectPhotos, name)).toBe(true);
      expect(effectPhotoUrl(effectPhotoPath(name))).toMatch(/\.webp$/);
    }
    for (const group of videoEffectCategories) {
      for (const effect of videoEffects.filter((e) => group.names.includes(e.name))) {
        expect(effectPhotoUrl(effectPhotoPath(effectReferenceCategory(effect, group.name)))).toBe(
          effectPhotoUrl(effectPhotoPath(group.name)),
        );
        if (group.name === 'Shake') expect(effectReferenceCategory(effect)).toBe('Shake');
      }
    }
  });
  it('previews supplied artwork and overlays on a plain backdrop, preserving selected footage', async () => {
    const mild = videoEffects.find((e) => e.name === 'Mild Shake')!;
    const chart = videoEffects.find((e) => e.name === 'Bar Chart 02')!;
    const authored = {
      ...mild,
      name: 'Artwork overlay',
      cover: { sha256: 'a'.repeat(64), ext: 'png' },
    };
    expect(effectSamplePath(mild, 'Shake')).toBe(effectPhotoPath('Shake'));
    expect(effectSamplePath(chart, 'Annual Highlights')).toBe(artworkBackdrop);
    // This sticker finishes at 1.44 seconds, before the usual thumbnail frame.
    const emoji = 'fx_script_3_lmao_emoji_ff030ce9';
    expect(artworkFrame(emoji)).toBeGreaterThan(0);
    expect(artworkFrame(emoji)).toBeLessThan(1.44 * 30);
    expect(effectSamplePath({ originalEffect: emoji }, 'All')).toBe(artworkBackdrop);
    expect(effectSamplePath({ ...mild, hasArtwork: true }, 'Shake')).toBe(artworkBackdrop);
    const sample = context();
    await previewVideoEffect(sample.ctx, authored);
    expect(sample.current()?.plan?.clips[0].source).toBe(artworkBackdrop);
    const selected = context(true);
    await previewVideoEffect(selected.ctx, authored);
    expect(selected.current()?.plan?.clips[0].source).toBe('prepared.mp4');
  });
  it('previews an effect on its card photo when there is no selected clip', async () => {
    const effect = videoEffects.find((p) => p.name === 'Mild Shake')!;
    const { ctx, current } = context();
    await previewVideoEffect(ctx, effect);
    expect(current()).toMatchObject({
      kind: 'preset',
      plan: {
        clips: [
          {
            source: effectPhotoPath('Shake'),
            clip: { props: { originalEffect: effect.originalEffect } },
          },
        ],
      },
    });
    expect(call).not.toHaveBeenCalled();
    await previewVideoEffect(ctx, effect, 'Annual Highlights');
    expect(current()?.plan?.clips[0].source).toBe(effectPhotoPath('Annual Highlights'));
  });
  it('previews a filter without editing or seeking the project', async () => {
    vi.mocked(call).mockResolvedValue(plan);
    const { ctx, current } = context();
    await previewFilter(ctx, filterPresets.find((p) => p.name === 'Sepia')!);
    expect(current()).toMatchObject({
      kind: 'preset',
      presetKind: 'filter',
      presetKey: 'Sepia',
      playing: true,
      plan,
    });
    expect(call).toHaveBeenCalledWith('preview_preset', {
      options: {
        sampleIndex: previewPhotoIndex('Sepia'),
        properties: {
          ...defaults,
          sepia: 1,
          contrast: 0.95,
        },
        transitionKind: null,
      },
    });
    expect(ctx.edit).not.toHaveBeenCalled();
    expect(ctx.setFrame).not.toHaveBeenCalled();
  });
  it('uses two-shot native previews for transitions even with a selection', async () => {
    vi.mocked(call).mockResolvedValue(plan);
    const { ctx, current } = context(true);
    await previewTransition(ctx, 'wipe_right');
    expect(call).toHaveBeenCalledWith('preview_preset', {
      options: {
        properties: defaults,
        transitionKind: 'wipe_right',
        sampleIndex: previewPhotoIndex('wipe_right'),
      },
    });
    expect(current()).toMatchObject({ presetKind: 'transition', presetKey: 'wipe_right' });
    expect(ctx.edit).not.toHaveBeenCalled();
  });
});
describe('selected clip preset isolation', () => {
  it('plays the selected shot on its own throughout a multi-clip effect preview', async () => {
    const { ctx, current } = context(true);
    const timeline = ctx.render!;
    const shot = timeline.clips[0];
    shot.clip = { ...clip, props: { ...clip.props, effectDisabled: true } };
    timeline.clips.unshift({ ...shot, clip: { ...clip, id: 'intro', start: 0, duration: 90 } });
    timeline.playbackIndex = { order: [0, 1], maxEnds: [90, 330] };
    await previewVideoEffect(ctx, videoEffects.find((p) => p.name === 'Glitch shake')!);
    const preview = current();
    expect(preview?.playing).toBe(true);
    const isolated = preview!.plan!;
    for (const frame of [0, 90, isolated.duration - 1]) {
      const { active } = playbackCandidates(isolated, frame);
      expect(active.map((rc) => rc.clip.id)).toEqual([clip.id]);
      expect(active[0].clip.props.effectDisabled).toBeFalsy();
    }
    expect(shot.clip.props.effectDisabled).toBe(true);
  });
  it('clones only the selected shot and retains its other settings', async () => {
    const { ctx, current } = context(true);
    const before = structuredClone(ctx.render);
    await previewVideoEffect(ctx, videoEffects.find((p) => p.name === 'RGB split')!);
    expect(call).not.toHaveBeenCalled();
    expect(current()).toMatchObject({
      playing: true,
      plan: {
        duration: 150,
        clips: [
          {
            audible: true,
            clip: {
              start: 0,
              sourceIn: 1,
              transition: null,
              props: { warmth: 0.3, rgbSplit: 0.012, shake: 0, scale: 0.8 },
            },
          },
        ],
      },
    });
    expect(ctx.render).toEqual(before);
    expect(ctx.edit).not.toHaveBeenCalled();
  });
  it('honors muted clips and retains their original fade timing in the bounded preview', () => {
    const { ctx } = context(true);
    ctx.render!.clips[0].audible = false;
    const preview = selectedPresetPlan(ctx, { sepia: 1 })!;
    expect(preview.clips[0].audible).toBe(false);
    expect(preview.clips[0].clip.audioEnabled).toBe(ctx.selectedClip!.audioEnabled);
    expect(preview.clips[0].clip.duration).toBe(ctx.selectedClip!.duration);
    expect(preview.duration).toBeLessThan(preview.clips[0].clip.duration);
  });
  it('falls back to sample media when the selected shot is not ready', () => {
    const { ctx } = context(true);
    ctx.render!.clips[0] = { ...ctx.render!.clips[0], previewReady: false };
    expect(selectedPresetPlan(ctx, { sepia: 1 })).toBeNull();
  });
});
describe('preset selection and explicit apply', () => {
  it('does not let a late filter response replace a newer title preview', async () => {
    let resolve!: (plan: RenderPlan) => void;
    vi.mocked(call)
      .mockReturnValueOnce(
        new Promise<RenderPlan>((done) => {
          resolve = done;
        }),
      )
      .mockResolvedValueOnce(plan);
    const { ctx, current } = context();
    const pending = previewFilter(ctx, filterPresets[0]);
    await previewTitle(ctx, 'neon');
    resolve(plan);
    await pending;
    expect(current()).toMatchObject({ kind: 'title', name: 'Neon' });
  });
  it('keeps the current picture, paused, until the next preview is ready', async () => {
    let resolve!: (plan: RenderPlan) => void;
    const shown = { ...plan, width: 640 };
    vi.mocked(call)
      .mockResolvedValueOnce(shown)
      .mockReturnValueOnce(
        new Promise<RenderPlan>((done) => {
          resolve = done;
        }),
      );
    const { ctx, current } = context();
    await previewTransition(ctx, 'wipe_right');
    ctx.setSource((source) => (source ? { ...source, frame: 12 } : source));
    const pending = previewTransition(ctx, 'wipe_left');
    expect(current()).toMatchObject({ presetKey: 'wipe_left', frame: 12, playing: false });
    expect(current() && 'plan' in current()! && current()!.plan?.width).toBe(640);
    resolve(plan);
    await pending;
    expect(current()).toMatchObject({ presetKey: 'wipe_left', frame: 0, playing: true });
    expect(current() && 'plan' in current()! && current()!.plan?.width).toBe(1920);
  });
  it('applies a preview exactly once through the existing editing action', async () => {
    const { ctx } = context(true);
    await previewFilter(ctx, filterPresets.find((p) => p.name === 'Sepia')!);
    applyPreviewPreset(ctx);
    expect(ctx.edit).toHaveBeenCalledTimes(1);
    expect(ctx.edit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'properties',
        id: clip.id,
        props: expect.objectContaining({ sepia: 1, shake: 0.025 }),
      }),
    );
    expect(ctx.source).toBeNull();
  });
});
describe('rendered source playback clock', () => {
  it('starts a freshly selected preview at zero and clamps the last frame', () => {
    const fps = { num: 30000, den: 1001 };
    expect(
      playbackPosition({
        state: { plan, frame: 0, playing: true },
        clock: { frame: 0, time: 5000 },
        now: 5000,
        fps,
      }).frame,
    ).toBe(0);
    expect(
      playbackPosition({
        state: { plan, frame: 0, playing: true },
        clock: { frame: 0, time: 5000 },
        now: 6001,
        fps,
      }).frame,
    ).toBe(30);
    expect(
      playbackPosition({
        state: { plan, frame: 0, playing: true },
        clock: { frame: 0, time: 0 },
        now: 10000,
        fps,
      }),
    ).toEqual({ frame: 149, ended: true });
  });
});

describe('preset tuning carries from preview to the timeline', () => {
  it('retains changes made while sample media is loading', async () => {
    let resolve!: (value: RenderPlan) => void;
    vi.mocked(call).mockReturnValue(
      new Promise<RenderPlan>((done) => {
        resolve = done;
      }),
    );
    const { ctx, current } = context();
    const pending = previewFilter(ctx, filterPresets[1]);
    updatePresetTuning(ctx, 'filterStrength', 0.35);
    const sample = context(true).ctx.render!;
    resolve(sample);
    await pending;
    expect(current()).toMatchObject({
      strength: 0.35,
      plan: { clips: [{ clip: { props: { filterStrength: 0.35 } } }] },
    });
    expect(ctx.edit).not.toHaveBeenCalled();
  });
  it('applies the chosen strength and keeps the other family intact', async () => {
    const { ctx, current } = context(true);
    await previewVideoEffect(ctx, videoEffects.find((p) => p.name === 'RGB split')!);
    updatePresetTuning(ctx, 'effectStrength', 0.25);
    expect(current()).toMatchObject({
      plan: { clips: [{ clip: { props: { effectStrength: 0.25, filterStrength: 1 } } }] },
    });
    applyPreviewPreset(ctx);
    expect(ctx.edit).toHaveBeenCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({ effectStrength: 0.25, filterStrength: 1 }),
      }),
    );
  });
  it('retimes transition scenes with half-second holds at rational frame rates', async () => {
    const { ctx } = context(true);
    const sample = ctx.render!;
    sample.clips.push(structuredClone(sample.clips[0]));
    sample.fps = { num: 30000, den: 1001 };
    vi.mocked(call).mockResolvedValue(sample);
    await previewTransition(ctx, 'wipe_right');
    updatePresetTuning(ctx, 'transitionSeconds', 3);
    const tuned = tunePreviewPlan(sample, ctx.source!);
    expect(tuned.duration).toBe(120);
    expect(
      tuned.clips.map((rc) => [rc.clip.start, rc.clip.duration, rc.clip.transition?.frames]),
    ).toEqual([
      [0, 105, undefined],
      [15, 105, 90],
    ]);
    applyPreviewPreset(ctx);
    expect(ctx.edit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'set_transition', frames: 90 }),
    );
  });
  it('starts hover motion at once, rests between loops and honors reduced motion stills', () => {
    expect(
      [0, 250, 500, 1000, 1500, 2000, 2250, 2750, 3000, 3500].map((t) => hoverFrame(t, 2, true)),
    ).toEqual([0, 8, 15, 30, 45, 60, 60, 0, 0, 15]);
    expect(hoverFrame(1000, 2, false)).toBe(20);
    expect(hoverFrame(1000, 5, false)).toBe(50);
  });
  it('mixes color strength with the unprocessed picture', () => {
    const rgb = [0.2, 0.4, 0.7],
      props = { ...defaults, sepia: 1 };
    expect(gradeColor(rgb, { ...props, filterStrength: 0 })).toEqual(rgb);
    const full = gradeColor(rgb, props),
      partial = gradeColor(rgb, { ...props, filterStrength: 0.6 });
    partial.forEach((value, i) => expect(value).toBeCloseTo(rgb[i] + (full[i] - rgb[i]) * 0.6));
  });
});
