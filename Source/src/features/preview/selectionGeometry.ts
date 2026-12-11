import type { Properties, RenderClip, RenderPlan } from '../../types';
import { animatedPicture } from './animation';
import { maskAt, type MaskShape } from './clipMask';
import { pictureGeometry } from './pictureTransform';
import { playbackCandidates } from './playbackIndex';

export type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Geometry = ReturnType<typeof pictureGeometry>['current'];
const full: Box = { left: 0, top: 0, right: 1, bottom: 1 };
const alphaBounds = new WeakMap<HTMLImageElement, Box | null>();

function measureImage(image: HTMLImageElement): Box | null {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
  const w = (canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)));
  const h = (canvas.height = Math.max(1, Math.round(image.naturalHeight * scale)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return full;
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  let left = w,
    top = h,
    right = -1,
    bottom = -1;
  for (let index = 0; index < w * h; index++) {
    if (pixels[index * 4 + 3] < 16) continue;
    const x = index % w,
      y = Math.floor(index / w);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return right < left
    ? null
    : { left: left / w, top: top / h, right: (right + 1) / w, bottom: (bottom + 1) / h };
}

function imageBounds(image: HTMLImageElement): Box | null {
  const cached = alphaBounds.get(image);
  if (cached !== undefined) return cached;
  let bounds: Box | null;
  try {
    bounds = measureImage(image);
  } catch {
    bounds = full;
  }
  alphaBounds.set(image, bounds);
  return bounds;
}

function croppedBounds(p: Properties, bounds: Box): Box | null {
  const width = 1 - p.cropLeft - p.cropRight;
  const height = 1 - p.cropTop - p.cropBottom;
  const left = Math.max(0, (bounds.left - p.cropLeft) / width);
  const right = Math.min(1, (bounds.right - p.cropLeft) / width);
  const top = Math.max(0, (bounds.top - p.cropTop) / height);
  const bottom = Math.min(1, (bounds.bottom - p.cropTop) / height);
  if (left >= right || top >= bottom) return null;
  return {
    left: p.video?.flipHorizontal ? 1 - right : left,
    right: p.video?.flipHorizontal ? 1 - left : right,
    top: p.video?.flipVertical ? 1 - bottom : top,
    bottom: p.video?.flipVertical ? 1 - top : bottom,
  };
}

export type SelectionLayer = {
  rc: RenderClip;
  geometry: Geometry;
  box: Box;
  props: Properties;
  mask?: MaskShape;
  cropped: number[];
};

export function selectionLayers(input: {
  plan: RenderPlan;
  frame: number;
  fps: number;
  image: (id: string) => HTMLImageElement | undefined;
}) {
  const { plan, frame, fps, image } = input;
  return playbackCandidates(plan, frame).active.flatMap((rc): SelectionLayer[] => {
    if (rc.kind !== 'video' || !rc.previewReady || (!rc.clip.title && !rc.clip.mediaId)) return [];
    const picture = animatedPicture(rc.clip, frame, plan.width, plan.height, fps);
    if (picture.props.opacity <= 0) return [];
    const decoded = image(rc.clip.id);
    if (rc.clip.title && !decoded) return [];
    const alpha = decoded ? imageBounds(decoded) : full;
    const box = alpha && croppedBounds(picture.props, alpha);
    if (!box) return [];
    const { current, cropped } = pictureGeometry(rc, picture, plan);
    const mask = picture.props.mask && maskAt(picture.props.mask, (frame - rc.clip.start) / fps);
    return [{ rc, geometry: current, box, props: picture.props, mask, cropped }];
  });
}

/** The layer's visible box: centre and size in canvas pixels from the frame centre. */
export function layerBox(layer: SelectionLayer, frame: Frame) {
  const { geometry: g, box } = layer;
  const center = worldPoint(g, { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
  return {
    x: center.x,
    y: center.y,
    width: g.w * (box.right - box.left),
    height: g.h * (box.bottom - box.top),
    angle: Math.atan2(g.sin, g.cos),
    scale: g.h / frame.height,
  };
}

export function worldPoint(g: Geometry, point: Point): Point {
  const x = (point.x - 0.5) * g.w,
    y = (point.y - 0.5) * g.h;
  return { x: g.x + x * g.cos - y * g.sin, y: g.y + x * g.sin + y * g.cos };
}

function insideMask(mask: MaskShape, point: Point) {
  if (mask.opacity <= 0) return false;
  let winding = 0;
  for (const path of mask.paths) {
    for (let i = 0; i < path.length; i++) {
      const [ax, ay] = path[i],
        [bx, by] = path[(i + 1) % path.length];
      if (ay > point.y === by > point.y) continue;
      if (ax + ((point.y - ay) * (bx - ax)) / (by - ay) > point.x) winding += by > ay ? 1 : -1;
    }
  }
  return winding !== 0;
}

type Frame = { width: number; height: number };
function contains(layer: SelectionLayer, point: Point, frame: Frame) {
  const { geometry: g, box, mask, cropped, props } = layer;
  const x = point.x - g.x,
    y = point.y - g.y;
  const u = 0.5 + (x * g.cos + y * g.sin) / g.w;
  const v = 0.5 + (-x * g.sin + y * g.cos) / g.h;
  if (u < box.left || u > box.right || v < box.top || v > box.bottom) return false;
  if (
    mask &&
    !insideMask(mask, { x: 0.5 + point.x / frame.width, y: 0.5 + point.y / frame.height })
  )
    return false;
  const [w, h] = cropped;
  const radius = (props.cornerRadius ?? 0) * Math.min(w, h);
  return (
    radius === 0 ||
    Math.hypot(
      Math.max(0, Math.abs(u - 0.5) * w - w / 2 + radius),
      Math.max(0, Math.abs(v - 0.5) * h - h / 2 + radius),
    ) <= radius
  );
}

export function hitLayer(layers: SelectionLayer[], point: Point, frame: Frame) {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (contains(layers[i], point, frame)) return layers[i];
  }
}
