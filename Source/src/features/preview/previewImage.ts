/**
 * An image the preview can upload to WebGL. Local and content-pack files are
 * served from the asset origin, not the app's, so without CORS the GPU upload
 * is refused and the player reports unreadable media. Every image that reaches
 * a preview texture must be created here.
 */
export function previewImage(url?: string) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  if (url !== undefined) image.src = url;
  return image;
}
