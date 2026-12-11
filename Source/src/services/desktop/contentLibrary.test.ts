import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clip } from '../../types';

const calls: { command: string; args: Record<string, unknown> }[] = [];
const responses = new Map<string, unknown>();
vi.mock('./client', () => ({
  desktop: true,
  assetUrl: (path: string) => 'asset://' + path,
  call: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    const response = responses.get(command);
    if (response instanceof Error) throw response;
    return typeof response === 'function' ? response(args) : response;
  },
}));
const library = await import('./contentLibrary');
const pack = await import('./contentPack');
const { animationAt, animationOptions, isTitleMotion } = await import(
  '../../features/preview/animation'
);
const sha256 = 'ab'.repeat(32);
const music = {
  id: 'audio:music:lofi',
  role: 'music',
  name: 'Lofi Morning',
  category: 'Lofi',
  duration: 153.2,
  file: { sha256, ext: 'mp3' },
};
const element = {
  id: 'media:element:arrow',
  role: 'element',
  name: 'Arrow',
  category: 'Arrow',
  duration: 5,
  hasAlpha: true,
  cover: { sha256, ext: 'png' },
  file: { sha256, ext: 'webm' },
};
const zoom = {
  id: 'motion:clip:zoom',
  name: 'Zoom',
  scene: 'animation_scene_in',
  category: 'In',
  titles: false,
  curves: {
    Scale_x: [
      [0, 0],
      [0.5, 80],
      [1, 100],
    ],
  },
};

function clip(inPreset: string): Clip {
  return {
    id: 'c',
    mediaId: 'm',
    name: 'Clip',
    start: 0,
    duration: 100,
    sourceIn: 0,
    audioEnabled: true,
    props: { animation: { keyframe: '', inPreset, outPreset: '', frames: 20 } },
  } as unknown as Clip;
}

beforeEach(() => {
  calls.length = 0;
  responses.clear();
});

describe('content library service', () => {
  it('validates audio and media manifest entries', () => {
    expect(library.libraryEntry('audio', music)).toMatchObject({
      section: 'music',
      kind: 'audio',
      duration: 153.2,
      file: { sha256, ext: 'mp3' },
    });
    expect(library.libraryEntry('media', element)).toMatchObject({
      section: 'elements',
      kind: 'video',
      hasAlpha: true,
      cover: { sha256, ext: 'png' },
    });
    expect(library.libraryEntry('media', { ...element, file: { sha256, ext: 'png' } })?.kind).toBe(
      'image',
    );
    expect(library.libraryEntry('audio', music)?.categories).toEqual(['Lofi']);
    expect(
      library.libraryEntry('audio', {
        ...music,
        role: 'sound-effect',
        categories: ['Whoosh', 'Transition', 'Whoosh', 7, ''],
      }),
    ).toMatchObject({ section: 'sound-effects', categories: ['Whoosh', 'Transition'] });
    expect(library.libraryEntry('audio', { ...music, role: 'element' })).toBeUndefined();
    expect(library.libraryEntry('audio', { ...music, file: { sha256: 'bad', ext: 'mp3' } })).toBe(
      undefined,
    );
    expect(
      library.libraryEntry('audio', { ...music, file: undefined, unavailable: 'Missing file.' }),
    ).toMatchObject({ unavailable: 'Missing file.' });
  });

  it('loads motions and library entries and feeds pack motions to the preview', async () => {
    responses.set('content_pack_status', { root: 'P', available: true, source: 'default' });
    responses.set('content_fonts', []);
    responses.set('content_manifest', ({ kind }: { kind: string }) =>
      kind === 'audio'
        ? { version: 1, entries: [music, { id: 'broken' }] }
        : kind === 'media'
          ? { version: 1, entries: [element] }
          : null,
    );
    responses.set('content_motions', [
      zoom,
      { ...zoom, id: 'motion:text:wipe', titles: true, curves: {}, unavailable: 'Needs text.' },
      { ...zoom, id: 'motion:text:legacy' },
      { ...zoom, id: 'motion:text:keyed', scene: 'keyframe' },
    ]);
    await pack.reloadContentPack();
    const loaded = await library.reloadContentLibrary();
    expect(loaded.entries.map((e) => e.id)).toEqual([music.id, element.id]);
    expect(animationOptions('animation_scene_in').some((p) => p.id === zoom.id)).toBe(true);
    expect(animationOptions('animation_scene_in').some((p) => p.id === 'motion:text:wipe')).toBe(
      false,
    );
    expect(loaded.motions.filter(isTitleMotion).map((p) => p.id)).toEqual([
      'motion:text:wipe',
      'motion:text:legacy',
      'motion:text:keyed',
    ]);
    for (const scene of ['animation_scene_in', 'keyframe']) {
      expect(animationOptions(scene).every((p) => !isTitleMotion(p) && p.scene === scene)).toBe(
        true,
      );
    }
    expect(animationAt(clip(zoom.id), 10).scaleX).toBeCloseTo(0.8);
    expect(animationAt(clip('motion:text:wipe'), 5).scaleX).toBe(1);
    expect(animationAt(clip('motion:clip:not-installed'), 5).scaleX).toBe(1);
  });

  it('requests library media by verified blob and display name', async () => {
    responses.set('add_content_media', { assetId: 'a1', snapshot: {} });
    const entry = library.libraryEntry('audio', music)!;
    expect((await library.addContentMedia(entry, 540)).assetId).toBe('a1');
    expect(calls.at(-1)).toEqual({
      command: 'add_content_media',
      args: { request: { sha256, ext: 'mp3', name: 'Lofi Morning', quality: 540 } },
    });
  });
});
