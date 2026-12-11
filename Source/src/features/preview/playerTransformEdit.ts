import type { Clip, KeyframeEase, Properties } from '../../types';
import { propertiesAt, propertyValue, writePropertiesAt } from './keyframes';
import { worldPoint, type Point, type SelectionLayer } from './selectionGeometry';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export type PlayerTransform = ReturnType<typeof startPlayerTransform>;

export function startPlayerTransform(input: {
  clip: Clip;
  layer: SelectionLayer;
  frame: number;
  fps: number;
  corner?: Corner;
  /** Animate unkeyed properties from the clip start (the Auto start preference). */
  autoStart?: boolean;
  /** Curve for new keys (the "curve for new keyframes" preference). */
  curve?: KeyframeEase;
}) {
  const { clip, layer, frame, fps, corner, autoStart, curve } = input;
  const at = (frame - clip.start) / fps;
  const { box, geometry } = layer;
  const left = corner?.endsWith('w');
  const top = corner?.startsWith('n');
  const fixed = worldPoint(geometry, {
    x: left ? box.right : box.left,
    y: top ? box.bottom : box.top,
  });
  const handle = worldPoint(geometry, {
    x: left ? box.left : box.right,
    y: top ? box.top : box.bottom,
  });
  return {
    original: clip.props,
    shown: propertiesAt(clip.props, at),
    visual: layer.props,
    cursor: { at, tolerance: 0.5 / fps, autoStart, curve },
    corner,
    fixed,
    diagonal: { x: handle.x - fixed.x, y: handle.y - fixed.y },
  };
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
function resize(edit: PlayerTransform, delta: Point): Properties {
  const { shown, fixed, diagonal, visual } = edit;
  const distance = diagonal.x ** 2 + diagonal.y ** 2;
  if (!distance) return shown;
  const desired = 1 + (diagonal.x * delta.x + diagonal.y * delta.y) / distance;
  const maxWidth = shown.keyframes?.scale?.length ? 50 : 10;
  const explicitY = shown.scaleY !== undefined;
  const height = propertyValue(shown, 'scaleY');
  const min = Math.max(0.01 / shown.scale, explicitY ? 0.0001 / height : 0);
  const max = Math.min(maxWidth / shown.scale, explicitY ? 1000 / height : Infinity);
  const scale = clamp(desired, min, max);
  return {
    ...shown,
    scale: shown.scale * scale,
    ...(explicitY && { scaleY: height * scale }),
    x: clamp(shown.x + (visual.x + (visual.anchorX ?? 0) - fixed.x) * (scale - 1), -100000, 100000),
    y: clamp(shown.y + (visual.y + (visual.anchorY ?? 0) - fixed.y) * (scale - 1), -100000, 100000),
  };
}

export function dragPlayerTransform(edit: PlayerTransform, delta: Point) {
  const { original, shown, cursor, corner } = edit;
  const next = corner
    ? resize(edit, delta)
    : {
        ...shown,
        x: clamp(shown.x + delta.x, -100000, 100000),
        y: clamp(shown.y + delta.y, -100000, 100000),
      };
  return writePropertiesAt(original, shown, next, cursor);
}
