// Unit conversions shared by the title design parsers.

/** Timeline ticks per second in JSON designs. */
export const TICKS = 1e7;
export const seconds = (ticks) => (Number(ticks) || 0) / TICKS;
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const finite = (value, fallback = 0) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;
export const round = (value, digits = 4) => Number(Number(value).toFixed(digits));

/** Layered title designs store colors as 0xRRGGBB integers. */
export function rgbColor(value) {
  return `#${((Number(value) >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
}

export function parseJson(text) {
  if (typeof text !== 'string') return text && typeof text === 'object' ? text : undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Two numbers from strings such as "x:0.5, y:0.4" or "Width:0.3, cy:0.2". */
export function pair(text) {
  const numbers = String(text ?? '').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? [];
  return numbers.length >= 2 ? [Number(numbers[0]), Number(numbers[1])] : undefined;
}

/** Shadow offset direction for the eight stored compass positions (y down). */
const directions = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [1, 0],
];
export function shadowOffset(direction, distance) {
  const [dx, dy] = directions[Number(direction)] ?? directions[3];
  const length = Math.hypot(dx, dy) || 1;
  return { dx: (dx / length) * distance, dy: (dy / length) * distance };
}
