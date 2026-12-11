/**
 * Number typed into a field, or null while the text is blank or still
 * incomplete (for example "-" or "."). Values outside `min`/`max` are clamped.
 */
export function parseNumberText(text: string, bounds: { min?: number; max?: number } = {}) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  const low = bounds.min ?? -Infinity;
  const high = bounds.max ?? Infinity;
  return Math.min(high, Math.max(low, n));
}
