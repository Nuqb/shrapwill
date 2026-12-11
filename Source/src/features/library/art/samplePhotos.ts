/** Sample photos scaled to thumbnail size, decoded once and shared by every tile. */
const cache = new Map<string, Promise<HTMLCanvasElement>>();
const cacheLimit = 32;

export function samplePhoto(url: string, width: number, height: number) {
  const key = `${width}x${height}:${url}`;
  let photo = cache.get(key);
  if (!photo) {
    const image = new Image();
    image.src = url;
    photo = image.decode().then(() => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.drawImage(image, 0, 0, width, height);
      return canvas;
    });
    photo.catch(() => cache.delete(key));
    if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value!);
    cache.set(key, photo);
  }
  return photo;
}
