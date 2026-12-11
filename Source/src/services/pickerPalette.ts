import type { TitleFill } from '../types';

type Shelf = 'recent' | 'presets';
type Gradient = Extract<TitleFill, { kind: 'gradient' }>;
const memory = new Map<string, string>();
function load<T>(key: string, valid: (item: unknown) => item is T): T[] {
  try {
    const values: unknown = JSON.parse(memory.get(key) ?? localStorage.getItem(key) ?? '[]');
    return Array.isArray(values) ? values.slice(0, 60).filter(valid) : [];
  } catch {
    return [];
  }
}
function store<T>(key: string, items: T[]) {
  const data = JSON.stringify(items);
  try {
    localStorage.setItem(key, data);
    memory.delete(key);
  } catch {
    memory.set(key, data);
  }
  return items;
}
const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export const readColors = (s: Shelf) => load('shrapwill-picker-' + s, hex);
export function rememberColor(s: Shelf, color: string) {
  const value = color.toLowerCase();
  return store(
    'shrapwill-picker-' + s,
    [value, ...readColors(s).filter((c) => c !== value)].slice(0, s === 'recent' ? 20 : 60),
  );
}
function isGradient(value: unknown): value is Gradient {
  const g = value as Partial<Gradient> | null;
  return (
    g?.kind === 'gradient' &&
    typeof g.angle === 'number' &&
    Math.abs(g.angle) <= 360 &&
    Array.isArray(g.stops) &&
    g.stops.length >= 2 &&
    g.stops.length <= 12 &&
    g.stops.every(
      (s, i, stops) =>
        s &&
        hex(s.color) &&
        typeof s.position === 'number' &&
        s.position >= 0 &&
        s.position <= 1 &&
        (!i || stops[i - 1].position <= s.position),
    )
  );
}
export const readGradients = (s: Shelf) => load('shrapwill-gradient-' + s, isGradient);
export function rememberGradient(s: Shelf, gradient: Gradient) {
  const value = JSON.stringify(gradient);
  return store(
    'shrapwill-gradient-' + s,
    [gradient, ...readGradients(s).filter((g) => JSON.stringify(g) !== value)].slice(
      0,
      s === 'recent' ? 20 : 60,
    ),
  );
}
