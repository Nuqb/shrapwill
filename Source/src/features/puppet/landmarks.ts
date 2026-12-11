import type { PuppetPin } from './rig';
export type Subject = 'body' | 'hand';
export type Detail = 'basic' | 'detailed';
export type Landmark = { x: number; y: number; visibility?: number; foreground?: boolean };

const shown = (p?: Landmark): p is Landmark =>
  !!p &&
  p.foreground !== false &&
  (p.visibility ?? 1) >= 0.72 &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1;

export function suggestPins(points: Landmark[], subject: Subject, detail: Detail): PuppetPin[] {
  const pins: PuppetPin[] = [];
  function add(label: string, indices: number[], radius: number, travel: number) {
    const group = indices.map((i) => points[i]);
    if (!group.every(shown)) return;
    const mean = (axis: 'x' | 'y') => group.reduce((n, p) => n + p[axis], 0) / group.length;
    pins.push({ label, x: mean('x'), y: mean('y'), radius, travel });
  }
  if (subject === 'hand') {
    add('Wrist', [0], 0.3, 0);
    add('Palm', [5, 9, 13, 17], 0.32, 0.45);
    for (const [finger, start] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].map(
      (name, i) => [name, i * 4 + 1] as const,
    )) {
      if (detail === 'detailed') {
        add(finger + ' base', [start], 0.14, 0.4);
        add(finger + ' joint', [start + 1], 0.13, 0.65);
        add(finger + ' outer joint', [start + 2], 0.11, 0.85);
      }
      if (detail === 'detailed' || start === 1 || start === 9)
        add(finger + ' tip', [start + 3], 0.14, 1);
    }
    return pins;
  }
  add('Head', [0], 0.46, 1);
  add('Chest', [11, 12], 0.55, 0.65);
  add('Hips', [23, 24], 0.5, 0);
  if (detail === 'detailed' || pins.length < 2) {
    for (const [side, offset] of [
      ['Left', 0],
      ['Right', 1],
    ] as const) {
      for (const [part, index, radius, travel] of [
        ['shoulder', 11, 0.32, 0.65],
        ['elbow', 13, 0.25, 0.8],
        ['wrist', 15, 0.2, 1],
        ['hip', 23, 0.32, 0],
        ['knee', 25, 0.29, 0.1],
        ['ankle', 27, 0.22, 0],
      ] as const)
        add(side + ' ' + part, [index + offset], radius, travel);
    }
  }
  return pins;
}
