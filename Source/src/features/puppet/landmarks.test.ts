import { describe, it, expect } from 'vitest';
import { suggestPins, type Landmark } from './landmarks';
describe('visible puppet pins', () => {
  const visible = () =>
    Array.from(
      { length: 33 },
      (): Landmark => ({ x: 0.4, y: 0.3, visibility: 0.95, foreground: true }),
    );
  it('skips occluded, outside and background joints instead of mirroring a visible arm', () => {
    const points = visible();
    points[13].visibility = 0.3;
    points[15].y = 1.2;
    points[23].foreground = false;
    const names = suggestPins(points, 'body', 'detailed').map((p) => p.label);
    expect(names).toContain('Right wrist');
    expect(names).not.toContain('Left elbow');
    expect(names).not.toContain('Left wrist');
    expect(names).not.toContain('Hips');
    expect(suggestPins([], 'body', 'basic')).toEqual([]);
  });
  it('uses separate wrist, palm and finger controls for a detailed hand', () => {
    const points = visible().slice(0, 21);
    const simple = suggestPins(points, 'hand', 'basic'),
      detail = suggestPins(points, 'hand', 'detailed');
    expect(detail.length).toBeGreaterThan(simple.length);
    expect(detail.find((p) => p.label === 'Wrist')?.travel).toBe(0);
    expect(detail.some((p) => p.label === 'Index outer joint')).toBe(true);
  });
});
