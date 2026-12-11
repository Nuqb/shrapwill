import type { TitleFill } from '../../types';
export type Paint = { color: string; opacity?: number; fill?: TitleFill | null };
export type Gradient = Extract<TitleFill, { kind: 'gradient' }>;
export const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));
export const validHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);
export function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
export function hexOf(values: number[]) {
  return (
    '#' +
    values
      .map((v) =>
        Math.round(clamp(v, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function hsvOf(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const v = Math.max(r, g, b),
    delta = v - Math.min(r, g, b);
  const sector =
    delta === 0
      ? 0
      : v === r
        ? (g - b) / delta
        : v === g
          ? 2 + (b - r) / delta
          : 4 + (r - g) / delta;
  return { h: (sector * 60 + 360) % 360, s: v === 0 ? 0 : delta / v, v };
}
export function hsvHex(h: number, s: number, v: number) {
  return hexOf(
    [5, 3, 1].map((n) => {
      const k = (n + h / 60) % 6;
      return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
    }),
  );
}
export function paintBackground(p: Paint) {
  if (p.fill?.kind === 'texture') return `url("${p.fill.image}") center / cover`;
  if (p.fill?.kind === 'gradient') return gradientCss(p.fill);
  return p.color;
}
export function gradientCss(g: Gradient, angle = g.angle) {
  return `linear-gradient(${angle + 90}deg,${g.stops.map((s) => s.color + ' ' + s.position * 100 + '%').join(',')})`;
}
export function newGradient(color: string): Gradient {
  return {
    kind: 'gradient',
    angle: 0,
    stops: [
      { position: 0, color },
      { position: 1, color: color.toLowerCase() === '#000000' ? '#ffffff' : '#000000' },
    ],
  };
}
export function sampleGradient(g: Gradient, position: number) {
  const right = g.stops.findIndex((s) => s.position >= position);
  if (right <= 0) return g.stops[right === 0 ? 0 : g.stops.length - 1].color;
  const a = g.stops[right - 1],
    b = g.stops[right],
    end = rgb(b.color);
  return hexOf(
    rgb(a.color).map(
      (v, i) => v + ((end[i] - v) * (position - a.position)) / (b.position - a.position),
    ),
  );
}
