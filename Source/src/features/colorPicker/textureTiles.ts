const names = [
  'Rose foil',
  'Prism foil',
  'Pearl satin',
  'Opal satin',
  'Obsidian',
  'Graphite',
  'Snow',
  'Ivory paper',
  'Plaster',
  'Brushed metal',
  'Black marble',
  'Bronze fleck',
  'Parchment',
  'Gold weave',
  'Linen',
];
const images = import.meta.glob<string>('./*.jpg', {
  eager: true,
  import: 'default',
  query: '?inline',
});
export function textureTiles() {
  return names.map((name) => ({
    name,
    image: images['./' + name.toLowerCase().replaceAll(' ', '-') + '.jpg'],
  }));
}
export async function importTexture(file: File) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error('Choose a PNG, JPEG, or WebP image under 16 MB.');
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    if (source.naturalWidth * source.naturalHeight > 40_000_000)
      throw Error('Choose an image under 40 megapixels.');
    const side = Math.min(source.naturalWidth, source.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(
      source,
      (source.naturalWidth - side) / 2,
      (source.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
