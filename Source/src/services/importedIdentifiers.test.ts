import { describe, expect, it } from 'vitest';
import { currentIdentifier } from './importedIdentifiers';

describe('imported identifiers', () => {
  it('keeps the hashed name and replaces only an older prefix', () => {
    expect(currentIdentifier('older_color_glitch_3be6fbfd')).toBe('fx_color_glitch_3be6fbfd');
    expect(currentIdentifier('older_lut_0123456789abcdef')).toBe('fx_lut_0123456789abcdef');
    expect(currentIdentifier('older_text_43c01156e9d7225f')).toBe('fx_text_43c01156e9d7225f');
  });
  it('leaves current and unrelated identifiers alone', () => {
    for (const id of ['fx_color_glitch_3be6fbfd', 'local_zoom_wipe', 'cinematic', ''])
      expect(currentIdentifier(id)).toBe(id);
  });
});
