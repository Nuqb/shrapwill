import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hasPortedShader,
  installPackPrograms,
  knownProgramKind,
  packProgramList,
  portedShader,
  subscribePackPrograms,
} from './features/preview/ported/registry';
import {
  missingEffectRecipe,
  missingPackRecipe,
  originalPortNotice,
  unavailableOriginal,
} from './features/preview/ported/availability';
import {
  packEffectCategories,
  packTransitionPresets,
  packVideoEffects,
} from './features/library/packPresets';
import { TitleFrameCache } from './features/preview/TitleFrameCache';
import type { RenderClip } from './types';

const blob = (char: string, ext: string) => ({ sha256: char.repeat(64), ext });
const recipe = (kind: string, sceneInputs: number, extra: Record<string, unknown> = {}) => ({
  kind,
  name: kind.toUpperCase(),
  status: 'shader',
  body: 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}',
  preamble: '',
  sceneInputs,
  family: sceneInputs === 1 ? 'effect' : '',
  category: 'Light Leaks',
  cover: blob('c', 'png'),
  textures: [{ files: [blob('a', 'mp4')], browserFrames: [blob('b', 'webp')], format: 'video' }],
  ...extra,
});

afterEach(() => installPackPrograms([]));

describe('content-pack recipes', () => {
  it('registers valid pack recipes beside compiled ones and notifies listeners', () => {
    const listener = vi.fn();
    const stop = subscribePackPrograms(listener);
    installPackPrograms([
      recipe('pack_glow', 1),
      recipe('local_pack_swipe', 2),
      recipe('warp_zoom', 2, { name: 'Replacement' }),
      recipe('Bad Kind', 1),
      { kind: 'pack_broken' },
      null,
    ]);
    stop();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(packProgramList().map((p) => p.kind)).toEqual(['pack_glow', 'local_pack_swipe']);
    expect(hasPortedShader('pack_glow')).toBe(true);
    expect(portedShader('warp_zoom')?.name).not.toBe('Replacement');
    expect(portedShader('pack_glow')?.textures?.[0].files[0]).toEqual(blob('a', 'mp4'));
  });

  it('lists pack transitions and effects with their covers and categories', () => {
    installPackPrograms([recipe('pack_glow', 1), recipe('local_pack_swipe', 2)]);
    const programs = packProgramList();
    expect(packTransitionPresets(programs)).toEqual([
      {
        kind: 'local_pack_swipe',
        name: 'LOCAL_PACK_SWIPE',
        category: 'Light Leaks',
        cover: blob('c', 'png'),
      },
    ]);
    const effects = packVideoEffects(programs);
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ originalEffect: 'pack_glow', cover: blob('c', 'png') });
    expect(packEffectCategories(effects)).toEqual([{ name: 'Light Leaks', names: ['PACK_GLOW'] }]);
  });

  it('files a recipe labelled only with its source folder under Other', () => {
    const pack = 'Download/Vendor/filter/glow';
    installPackPrograms([
      recipe('pack_glow', 1, { category: 'Vendor', pack }),
      recipe('pack_haze', 1, { category: 'Haze', pack }),
    ]);
    expect(packProgramList().map((p) => p.category)).toEqual(['Other', 'Haze']);
  });

  it('shows pack recipes as unavailable while their pack is missing', () => {
    expect(knownProgramKind('local_pack_swipe')).toBe(false);
    expect(missingPackRecipe('local_pack_swipe')).toBe(true);
    expect(unavailableOriginal('local_pack_swipe')).toBe(true);
    expect(originalPortNotice('local_pack_swipe')).toMatch(/content pack/);
    expect(missingEffectRecipe('pack_glow')).toBe(true);
    // Built-in transitions and compiled recipes are never reported as missing content.
    expect(missingPackRecipe('wipe_left')).toBe(false);
    expect(missingPackRecipe('fade')).toBe(false);
    expect(missingPackRecipe('warp_zoom')).toBe(false);
    expect(missingEffectRecipe('')).toBe(false);
    installPackPrograms([recipe('local_pack_swipe', 2), recipe('pack_glow', 1)]);
    expect(unavailableOriginal('local_pack_swipe')).toBe(false);
    expect(missingEffectRecipe('pack_glow')).toBe(false);
  });
});

function titleClip(source: string, start = 0): RenderClip {
  return {
    source,
    clip: { id: 't', start, duration: 50, title: { template: {} } },
  } as unknown as RenderClip;
}

describe('animated title frames', () => {
  it('keeps the latest rendered draft visible while a newer style is rendering', async () => {
    const requests: { text?: string; finish: (image: HTMLImageElement) => void }[] = [];
    const cache = new TitleFrameCache(
      () => {},
      (_id, _frame, draft) => new Promise((finish) => requests.push({ text: draft?.text, finish })),
    );
    const clip = titleClip('saved.png');
    const draft = (text: string) => ({ ...clip, draftTitle: { ...clip.clip.title!, text } });
    cache.image(draft('first'), 0);
    cache.image(draft('intermediate'), 0);
    cache.image(draft('latest'), 0);
    const first = {} as HTMLImageElement;
    requests[0].finish(first);
    await vi.waitFor(() => expect(requests.map((r) => r.text)).toEqual(['first', 'latest']));
    expect(cache.image(draft('latest'), 0)).toBe(first);
    const latest = {} as HTMLImageElement;
    requests[1].finish(latest);
    await vi.waitFor(() => expect(cache.image(draft('latest'), 0)).toBe(latest));
    expect(cache.image(clip, 0)).toBeUndefined();
    cache.dispose();
  });
  it('requests one frame at a time, newest first, and redraws when one is ready', async () => {
    const pending: { frame: number; resolve: (image: HTMLImageElement) => void }[] = [];
    const load = vi.fn(
      (_clip: string, frame: number) =>
        new Promise<HTMLImageElement>((resolve) => pending.push({ frame, resolve })),
    );
    const changed = vi.fn();
    const cache = new TitleFrameCache(changed, load);
    const clip = titleClip('poster-a.png', 10);
    expect(TitleFrameCache.animated(clip)).toBe(true);
    expect(cache.image(clip, 10)).toBeUndefined();
    expect(cache.image(clip, 11)).toBeUndefined();
    expect(cache.image(clip, 12)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    const first = {} as HTMLImageElement;
    pending[0].resolve(first);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(cache.image(clip, 10)).toBe(first);
    // Frame 11 was superseded by 12 while the first request was rendering.
    expect(load.mock.calls.map(([, frame]) => frame)).toEqual([0, 2]);
    cache.dispose();
  });

  it('keys frames by the poster so newly installed content is fetched again', async () => {
    const load = vi.fn(async () => ({}) as HTMLImageElement);
    const cache = new TitleFrameCache(() => {}, load);
    cache.image(titleClip('poster-missing.png'), 3);
    await vi.waitFor(() => expect(cache.image(titleClip('poster-missing.png'), 3)).toBeDefined());
    expect(cache.image(titleClip('poster-installed.png'), 3)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('falls back to the poster when a frame cannot be rendered', async () => {
    const load = vi.fn(async () => Promise.reject(Error('no frame')));
    const changed = vi.fn();
    const cache = new TitleFrameCache(changed, load);
    cache.image(titleClip('poster.png'), 4);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(cache.image(titleClip('poster.png'), 4)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
