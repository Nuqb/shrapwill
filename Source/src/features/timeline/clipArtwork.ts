import { clipGainAt } from '../preview/audio';
import type { Clip, Filmstrip, MediaAsset } from '../../types';

/** Clip-local pixel range worth drawing, with a margin so scrolling stays filled. */
export interface Span {
  from: number;
  to: number;
}

const MARGIN = 240;

/**
 * The part of a clip that is on screen. Lanes start after the `head` column,
 * so a clip at `left` is visible from `scrollX - left` for `viewport - head` px.
 */
export function visibleSpan(view: {
  left: number;
  width: number;
  scrollX: number;
  lane: number;
}): Span {
  const from = Math.max(0, view.scrollX - view.left - MARGIN);
  const to = Math.min(view.width, view.scrollX - view.left + view.lane + MARGIN);
  return { from, to: Math.max(from, to) };
}

/** Source seconds shown at a clip-local x position. */
export function sourceSecondsAt(clip: Clip, x: number, ppf: number, fps: number) {
  return clip.sourceIn + x / ppf / fps;
}

export interface FilmstripTile {
  x: number;
  frame: number;
}

/**
 * Tiles laid edge to edge on a grid anchored to source time, each showing the
 * strip frame nearest its middle. Anchoring keeps frames still on screen while
 * an edge is trimmed; the first tile may start before the clip and is clipped.
 */
export function filmstripTiles(
  strip: Filmstrip,
  view: { asset: MediaAsset; clip: Clip; ppf: number; fps: number },
  tileWidth: number,
  span: Span,
): FilmstripTile[] {
  const { asset, clip, ppf, fps } = view;
  if (tileWidth <= 0 || asset.duration <= 0 || strip.frames < 1) return [];
  const offset = clip.sourceIn * fps * ppf;
  const tiles: FilmstripTile[] = [];
  const first = Math.floor((span.from + offset) / tileWidth);
  const last = Math.ceil((span.to + offset) / tileWidth);
  for (let k = first; k < last; k++) {
    const x = k * tileWidth - offset;
    const seconds = sourceSecondsAt(clip, x + tileWidth / 2, ppf, fps);
    const position = Math.min(0.999999, Math.max(0, seconds / asset.duration));
    tiles.push({ x, frame: Math.floor(position * strip.frames) });
  }
  return tiles;
}

/** Where a strip frame sits: its chunk image, slot within it, and the chunk's frame count. */
export function stripFrame(strip: Filmstrip, frame: number) {
  const per = Math.max(1, strip.chunkFrames);
  const chunk = Math.floor(frame / per);
  const path = strip.chunks[chunk];
  if (!path) return null;
  return { path, slot: frame % per, count: Math.min(per, strip.frames - chunk * per) };
}

/** Loudest stored peak, so quiet recordings still fill their row. */
const peaks = new WeakMap<number[], number>();
export function loudestPeak(waveform: number[]) {
  let peak = peaks.get(waveform);
  if (peak === undefined) {
    peak = waveform.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    peaks.set(waveform, peak);
  }
  return peak;
}

/** Decibel range drawn below the loudest peak; quieter detail reads as silence. */
const RANGE_DB = 42;
/** Boost above unity volume that still grows the bars before they fill the row. */
const HEADROOM_DB = 12;

/**
 * Maps a peak to 0..1 on a decibel scale relative to the loudest peak, after
 * the clip's linear `gain`. At unity gain the loudest peak leaves headroom so
 * raising the volume visibly grows the bars.
 */
export function displayLevel(value: number, loudest: number, gain = 1) {
  if (loudest <= 0 || value <= 0 || gain <= 0) return 0;
  const db = 20 * Math.log10(Math.min(1, value / loudest) * gain);
  return Math.max(0, Math.min(1, (RANGE_DB + db) / (RANGE_DB + HEADROOM_DB)));
}

/**
 * Levels for bars of `step` px across the span: each bar takes the loudest
 * peak in the source range it covers, so short sounds are not skipped, scaled
 * by the clip's volume, volume keys and fades at that point.
 */
export function waveformLevels(
  view: { asset: MediaAsset; clip: Clip; ppf: number; fps: number },
  span: Span,
  step: number,
): number[] {
  const { asset, clip, ppf, fps } = view;
  const data = asset.waveform;
  if (!data.length || asset.duration <= 0 || span.to <= span.from) return [];
  const loudest = loudestPeak(data);
  const perSecond = data.length / asset.duration;
  const levels: number[] = [];
  for (let x = span.from; x < span.to; x += step) {
    const start = Math.floor(sourceSecondsAt(clip, x, ppf, fps) * perSecond);
    const end = Math.ceil(sourceSecondsAt(clip, x + step, ppf, fps) * perSecond);
    let peak = 0;
    for (let i = Math.max(0, start); i < Math.min(data.length, Math.max(end, start + 1)); i++) {
      peak = Math.max(peak, Math.abs(data[i]));
    }
    const gain = clipGainAt(clip, (x + step / 2) / ppf, fps);
    levels.push(displayLevel(peak, loudest, gain));
  }
  return levels;
}
