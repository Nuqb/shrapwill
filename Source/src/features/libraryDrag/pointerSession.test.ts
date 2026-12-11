import { afterEach, describe, expect, it, vi } from 'vitest';
import { targetAt } from './pointerSession';
import type { LibraryItem } from './types';

/** A pointer over a lane of `row`, 100px from the lane's left edge (5 frames at 20px). */
function pointerOverLane(row: Record<string, string>) {
  const rowElement = { dataset: row, closest: () => null };
  const lane = {
    dataset: { ppf: '20' },
    getBoundingClientRect: () => ({ left: 0 }),
    closest: (selector: string) => (selector === '.track-row' ? rowElement : null),
  };
  const hit = { closest: (selector: string) => (selector === '.track-lane' ? lane : null) };
  vi.stubGlobal('document', { elementFromPoint: () => hit });
}

const template: LibraryItem = {
  type: 'template',
  id: 'tpl',
  name: 'Split screen',
  kind: 'video',
  duration: 4,
};

describe('library drop targets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('targets new tracks for a template over any lane', () => {
    pointerOverLane({ track: 'audio-1', kind: 'audio', locked: 'true' });
    expect(targetAt(template, 100, 10)).toEqual({ trackId: '', frame: 5, ppf: 20, newTrack: true });
  });

  it('targets the hovered track for media', () => {
    pointerOverLane({ track: 'video-1', kind: 'video', locked: 'false' });
    const media: LibraryItem = { ...template, type: 'media' };
    expect(targetAt(media, 100, 10)).toEqual({ trackId: 'video-1', frame: 5, ppf: 20 });
  });

  it('rejects a locked track for media', () => {
    pointerOverLane({ track: 'video-1', kind: 'video', locked: 'true' });
    expect(targetAt({ ...template, type: 'media' }, 100, 10)).toBeNull();
  });
});
