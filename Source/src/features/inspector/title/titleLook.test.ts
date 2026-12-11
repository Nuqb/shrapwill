import { describe, expect, it } from 'vitest';
import type { Title } from '../../../types';
import { copyTitleLook, noneLook, plainLook, rememberLook } from './titleLook';

const presets = new Set(['lettering-text-style-1', 'lettering-text-style-2']);

describe('title None preset', () => {
  it('keeps the look from before the first preset was picked', () => {
    const earlier = rememberLook('clip-a', { style: 'cinematic', color: '#ffcc00' });
    rememberLook('clip-a', { style: 'lettering-text-style-2', color: '#ffffff' });
    expect(rememberLook('clip-a', { style: 'plain', color: '#000000' })).toEqual(earlier);
    expect(noneLook(earlier, presets)).toEqual({ style: 'cinematic', color: '#ffcc00' });
  });

  it('falls back to plain white when the earlier look was itself a preset', () => {
    const earlier = rememberLook('clip-b', { style: 'lettering-text-style-1', color: '#ff0000' });
    expect(noneLook(earlier, presets)).toEqual(plainLook);
  });

  it('restores a plain title with its own color', () => {
    const earlier = rememberLook('clip-c', { style: 'plain', color: '#00ff00' });
    expect(noneLook(earlier, presets)).toEqual({ style: 'plain', color: '#00ff00' });
  });
});

describe('copying a title look', () => {
  it('takes style, colour, size and formatting but keeps the words and speaker', () => {
    const target: Title = {
      text: 'Wow',
      style: 'plain',
      fontSize: 60,
      color: '#ffffff',
      imagePath: 'cached.png',
      caption: { id: 's1', name: 'Speaker 1' },
    };
    const source: Title = {
      text: 'Saved',
      style: 'cinematic',
      fontSize: 90,
      color: '#ff0000',
      imagePath: null,
      format: { italic: true },
    };
    expect(copyTitleLook(target, source)).toEqual({
      ...target,
      style: 'cinematic',
      fontSize: 90,
      color: '#ff0000',
      format: { italic: true },
      imagePath: null,
    });
  });
});
