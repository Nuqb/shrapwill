import { worldPoint, type Point, type SelectionLayer } from './selectionGeometry';

// Frame coordinates are centered on the canvas. Capture the selection bounds
// once so a snapped preview never becomes the origin for the next pointer move.
export function playerSnapTargets(layer: SelectionLayer, frame: { width: number; height: number }) {
  const { geometry, box } = layer;
  const corners = [box.left, box.right].flatMap((x) =>
    [box.top, box.bottom].map((y) => worldPoint(geometry, { x, y })),
  );
  function targets(axis: keyof Point, size: number) {
    const positions = corners.map((point) => point[axis]);
    const min = Math.min(...positions);
    const max = Math.max(...positions);
    return [
      { delta: -(min + max) / 2, percent: 50 },
      { delta: -size / 2 - min, percent: 0 },
      { delta: size / 2 - max, percent: 100 },
    ];
  }
  return { x: targets('x', frame.width), y: targets('y', frame.height) };
}

export function snapPlayerAxis(
  delta: number,
  targets: ReturnType<typeof playerSnapTargets>['x'],
  scale: number,
) {
  const nearest = targets.reduce((best, target) =>
    Math.abs(target.delta - delta) < Math.abs(best.delta - delta) ? target : best,
  );
  return Math.abs(nearest.delta - delta) * scale <= 6 ? nearest : { delta, percent: undefined };
}
