// Estimate two editable interior points only when an upright silhouette separates
// from a fairly uniform border. The two points make no claim about hidden limbs.
function portraitSilhouette(bitmap) {
  const scale = 144 / Math.max(bitmap.width, bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const border = [];
  for (let x = 0; x < w; x++) border.push(x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const channels = [0, 1, 2, 3].map((c) => {
    const values = border.map((i) => pixels[i * 4 + c]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  const distance = (i) =>
    Math.max(...channels.map((base, c) => Math.abs(pixels[i * 4 + c] - base)));
  if (border.filter((i) => distance(i) < 26).length < border.length * 0.82) return;
  const mask = Uint8Array.from({ length: w * h }, (_, i) =>
    pixels[i * 4 + 3] > 64 && distance(i) > 32 ? 1 : 0,
  );
  let largest = [];
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed]) continue;
    const group = [seed];
    mask[seed] = 0;
    for (let j = 0; j < group.length; j++) {
      const i = group[j];
      for (const n of [i - w, i + w, i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1]) {
        if (mask[n]) {
          mask[n] = 0;
          group.push(n);
        }
      }
    }
    if (group.length > largest.length) largest = group;
  }
  if (largest.length < w * h * 0.035 || largest.length > w * h * 0.75) return;
  const rows = Array.from({ length: h }, () => []);
  for (const i of largest) rows[Math.floor(i / w)].push(i % w);
  const widest = Math.max(...rows.map((row) => row.length));
  const substantial = rows.map((row) => row.length >= widest * 0.18);
  const top = substantial.indexOf(true),
    bottom = substantial.lastIndexOf(true);
  const height = bottom - top;
  if (height < h * 0.28 || height < widest * 1.15) return;
  const upper = rows[Math.round(top + height * 0.15)],
    middle = rows[Math.round(top + height * 0.53)];
  if (upper.length < 3 || upper.length > middle.length * 0.85) return;
  const center = (row, fraction) => ({
    x: (row.sort((a, b) => a - b)[Math.floor(row.length * 0.5)] + 0.5) / w,
    y: (Math.round(top + height * fraction) + 0.5) / h,
  });
  return [center(upper, 0.15), center(middle, 0.53)];
}
