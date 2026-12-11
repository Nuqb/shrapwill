import { describe, expect, it } from 'vitest';
import rust from '../crates/core/src/model/blend.rs?raw';
import catalog from './features/library/catalog/blend-modes.json';
import { blendIndex, blendModeNames, blendModes } from './features/preview/blend';

describe('blend modes', () => {
  it('match the core model list in the same order', () => {
    const listed = [...rust.matchAll(/^\s+"([a-z_]+)",$/gm)].map((m) => m[1]);
    expect(listed).toEqual([...blendModes]);
    expect(catalog).toEqual([...blendModes]);
  });
  it('name every mode and treat empty or unknown values as Normal', () => {
    for (const mode of blendModes) expect(blendModeNames[mode]).toBeTruthy();
    expect(blendIndex('')).toBe(0);
    expect(blendIndex(undefined)).toBe(0);
    expect(blendIndex('not-a-mode')).toBe(0);
    expect(blendIndex('screen')).toBe(blendModes.indexOf('screen'));
  });
});
