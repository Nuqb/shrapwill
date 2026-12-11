import { describe, expect, it } from 'vitest';
import { defaults, type Clip, type MediaAsset } from '../../types';
import { staleArtwork } from '../../app/session/useMediaArtwork';
import {
  displayLevel,
  filmstripTiles,
  stripFrame,
  visibleSpan,
  waveformLevels,
} from './clipArtwork';

const strip = {
  chunks: ['a.jpg', ''],
  frames: 20,
  chunkFrames: 15,
  tileWidth: 96,
  tileHeight: 54,
};
function asset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'm',
    path: 'clip.mp4',
    name: 'clip.mp4',
    kind: 'video',
    duration: 100,
    width: 1920,
    height: 1080,
    hasAudio: true,
    previewPath: null,
    thumbnailPath: null,
    waveform: [],
    missing: false,
    analysis: { version: 3, filmstrip: strip },
    ...overrides,
  };
}
const clip = (sourceIn = 0) =>
  ({ id: 'c', start: 0, duration: 3000, sourceIn, props: defaults }) as Clip;

describe('timeline clip artwork', () => {
  it('shows different frames across a clip instead of repeating one', () => {
    // 3000 frames at 30 fps over 1500 px: 100 s of source, 5 s per strip frame.
    const tiles = filmstripTiles(strip, { asset: asset(), clip: clip(), ppf: 0.5, fps: 30 }, 48, {
      from: 0,
      to: 1500,
    });
    const frames = tiles.map((t) => t.frame);
    expect(frames[0]).toBe(0);
    expect(frames.at(-1)).toBe(19);
    expect(new Set(frames).size).toBeGreaterThan(15);
    expect(frames).toEqual([...frames].sort((a, b) => a - b));
  });
  it('follows the trimmed source start', () => {
    const [first] = filmstripTiles(
      strip,
      { asset: asset(), clip: clip(50), ppf: 0.5, fps: 30 },
      48,
      { from: 0, to: 48 },
    );
    // 50 s in is 750 source px; the grid tile covering it starts 30 px before the clip.
    expect(first).toEqual({ x: -30, frame: 9 });
  });
  it('keeps frames still on screen while the left edge is trimmed', () => {
    const view = (sourceIn: number) => ({
      asset: asset(),
      clip: clip(sourceIn),
      ppf: 0.5,
      fps: 30,
    });
    const span = { from: 0, to: 480 };
    // Trimming 10 s moves the clip start 150 px right; tiles shift back by the same amount.
    const before = filmstripTiles(strip, view(40), 48, { from: 0, to: 700 }).map((t) => [
      t.x,
      t.frame,
    ]);
    const after = filmstripTiles(strip, view(50), 48, span).map((t) => [t.x + 150, t.frame]);
    expect(after.every(([x, frame]) => before.some(([bx, bf]) => bx === x && bf === frame))).toBe(
      true,
    );
  });
  it('finds each frame in its chunk and waits for unfinished chunks', () => {
    expect(stripFrame(strip, 14)).toEqual({ path: 'a.jpg', slot: 14, count: 15 });
    expect(stripFrame(strip, 15)).toBeNull();
  });
  it('only lays out tiles near the visible part of very wide clips', () => {
    const span = visibleSpan({ left: 0, width: 500_000, scrollX: 100_000, lane: 1600 });
    expect(span.from).toBeGreaterThan(99_000);
    expect(span.to - span.from).toBeLessThan(2500);
  });
  it('keeps a short sound between bars and scales quiet audio to the row', () => {
    const waveform = Array.from({ length: 1000 }, () => 0.001);
    waveform[503] = 0.05; // a single quiet click
    const levels = waveformLevels(
      { asset: asset({ waveform }), clip: clip(), ppf: 0.5, fps: 30 },
      { from: 0, to: 1500 },
      10,
    );
    const loudest = displayLevel(0.05, 0.05);
    expect(loudest).toBeGreaterThan(0.7);
    expect(Math.max(...levels)).toBe(loudest);
    expect(levels.filter((v) => v === loudest)).toHaveLength(1);
    expect(displayLevel(0.001, 0.05)).toBeLessThan(0.25);
    expect(displayLevel(0, 0.05)).toBe(0);
  });
  it('grows and shrinks bars with the clip volume, volume keys and fades', () => {
    const waveform = Array.from({ length: 1000 }, () => 0.02);
    const view = (props: Partial<Clip['props']>) => ({
      asset: asset({ waveform }),
      clip: { ...clip(), props: { ...defaults, ...props } } as Clip,
      ppf: 0.5,
      fps: 30,
    });
    const span = { from: 0, to: 1500 };
    const [unity] = waveformLevels(view({}), { from: 700, to: 710 }, 10);
    const [louder] = waveformLevels(view({ gainDb: 6 }), { from: 700, to: 710 }, 10);
    const [quieter] = waveformLevels(view({ gainDb: -12 }), { from: 700, to: 710 }, 10);
    expect(louder).toBeGreaterThan(unity);
    expect(quieter).toBeLessThan(unity);
    expect(waveformLevels(view({ gainDb: 24 }), span, 10)[0]).toBe(1);
    expect(waveformLevels(view({ gainDb: -60 }), span, 10)[0]).toBe(0);

    const keyed = waveformLevels(
      view({
        keyframes: {
          gainDb: [
            { at: 0, value: -24 },
            { at: 100, value: 0 },
          ],
        },
      }),
      span,
      10,
    );
    expect(keyed[0]).toBeLessThan(keyed.at(-1)!);
    const faded = waveformLevels(view({ fadeIn: 300 }), span, 10);
    expect(faded[0]).toBeLessThan(faded[100]);
  });
  it('requests artwork only for media prepared by an older version', () => {
    const assets = [
      asset({ id: 'old', analysis: undefined }),
      asset({ id: 'current' }),
      asset({ id: 'gone', analysis: undefined, missing: true }),
      asset({ id: 'still', kind: 'image', hasAudio: false, analysis: undefined }),
    ];
    expect(staleArtwork(assets).map((a) => a.id)).toEqual(['old']);
  });
});
