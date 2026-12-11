export const aspectRatios = ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '21:9'];
export const frameRates = [
  '24000/1001',
  '24/1',
  '25/1',
  '30000/1001',
  '30/1',
  '50/1',
  '60000/1001',
  '60/1',
];

export function aspectLabel(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return '';
  let a = width,
    b = height;
  while (b) [a, b] = [b, a % b];
  if (width / a === 7 && height / a === 3) return '21:9';
  return a ? `${width / a}:${height / a}` : '';
}

export function exportDimensions(width: number, height: number, shortEdge: number) {
  return dimensions(aspectLabel(width, height), shortEdge || Math.min(width, height), 1920);
}

export function dimensions(ratio: string, shortEdge: number, maxEdge = 7680) {
  const [w, h] = ratio.split(':').map(Number);
  const scale = Math.min(shortEdge / Math.min(w, h), maxEdge / Math.max(w, h));
  const even = (value: number) => Math.round((value * scale) / 2) * 2;
  return { width: even(w), height: even(h) };
}
