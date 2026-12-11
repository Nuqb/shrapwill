import { describe, expect, it } from 'vitest';
import { parseNumberText } from './numberText';

describe('typing numbers into fields', () => {
  it('treats blank and unfinished text as no value yet', () => {
    expect(parseNumberText('')).toBeNull();
    expect(parseNumberText('  ')).toBeNull();
    expect(parseNumberText('-')).toBeNull();
    expect(parseNumberText('.')).toBeNull();
  });
  it('reads typed numbers and keeps them inside the allowed range', () => {
    expect(parseNumberText('2')).toBe(2);
    expect(parseNumberText(' 1.5 ')).toBe(1.5);
    expect(parseNumberText('400', { min: 8, max: 250 })).toBe(250);
    expect(parseNumberText('1', { min: 8, max: 250 })).toBe(8);
  });
});
