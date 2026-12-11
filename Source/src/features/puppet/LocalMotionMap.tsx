import { useRef, useState, type PointerEvent } from 'react';
import { neckPivot, type PuppetPin } from './rig';
import { createPortal } from 'react-dom';

export type DrawingTool = 'nod' | 'custom' | 'direction' | 'resize' | 'cutout';
type Point = { x: number; y: number };
type Area = { center: Point; radius: [number, number] };

function ellipse(a: Point, b: Point): Area {
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    radius: [Math.abs(a.x - b.x) / 2, Math.abs(a.y - b.y) / 2],
  };
}

export function LocalMotionMap({
  hintHost,
  displaySize,
  tool,
  pin,
  guides,
  finish,
  cancel,
}: {
  hintHost?: HTMLElement | null;
  displaySize?: { width: number; height: number };
  tool: DrawingTool | null;
  pin?: PuppetPin;
  guides: boolean;
  finish: (pin: PuppetPin) => void;
  cancel: () => void;
}) {
  const [bounds, setBounds] = useState<Area>();
  const [cursor, setCursor] = useState<Point>();
  const start = useRef<Point | null>(null);
  const pointer = useRef<number | null>(null);
  const stored = pin?.local && { center: pin, radius: pin.local.radius };
  const aiming = tool === 'direction' || (tool === 'custom' && !!bounds);
  const pivot = !tool && pin?.local?.nod ? neckPivot(pin.local) : null;
  const area = aiming
    ? (bounds ?? stored)
    : tool
      ? start.current && cursor && ellipse(start.current, cursor)
      : stored;
  const tip = aiming
    ? cursor
    : !tool && pin?.local
      ? { x: pin.x + pin.local.offset[0], y: pin.y + pin.local.offset[1] }
      : undefined;
  function point(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return {
      x: clamp((e.clientX - box.left) / box.width),
      y: clamp((e.clientY - box.top) / box.height),
    };
  }
  function save(a: Area, offset: [number, number]) {
    finish({
      label:
        tool === 'direction' && pin ? pin.label : tool === 'nod' ? 'Head nod' : 'Custom motion',
      x: a.center.x,
      y: a.center.y,
      radius: pin && tool === 'direction' ? pin.radius : 0.25,
      travel: pin && tool === 'direction' ? pin.travel : 1,
      local: {
        ...(tool === 'direction' ? pin?.local : {}),
        radius: a.radius,
        offset,
        nod: tool === 'nod' || (tool === 'direction' && !!pin?.local?.nod),
      },
    });
  }
  if (!tool && (!guides || !area)) return null;
  const hint = tool && (
    <div className="puppet-draw-hint" onPointerDown={(e) => e.stopPropagation()}>
      <span>
        {aiming
          ? 'Point to the motion endpoint'
          : tool === 'nod'
            ? 'Drag an oval around the head'
            : 'Drag an oval around the moving part'}
      </span>
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </div>
  );
  return (
    <>
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-label="Local motion area"
        className={'puppet-area' + (tool ? ' drawing' : '')}
        onPointerDown={(e) => {
          if (e.button !== 0 || pointer.current !== null) return;
          e.stopPropagation();
          pointer.current = e.pointerId;
          start.current = point(e);
          setCursor(start.current);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (aiming || pointer.current === e.pointerId) setCursor(point(e));
        }}
        onPointerCancel={() => {
          pointer.current = null;
          start.current = null;
          setCursor(undefined);
        }}
        onPointerUp={(e) => {
          if (e.pointerId !== pointer.current || !start.current) return;
          pointer.current = null;
          const end = point(e);
          const drawn = ellipse(start.current, end);
          start.current = null;
          const box = e.currentTarget.getBoundingClientRect();
          const visibleArea =
            drawn.radius.every((r) => r >= 0.001) &&
            drawn.radius[0] * box.width >= 1.5 &&
            drawn.radius[1] * box.height >= 1.5;
          if (tool === 'resize' && pin?.local && visibleArea) {
            const local = pin.local;
            finish({
              ...pin,
              ...drawn.center,
              local: {
                ...local,
                radius: drawn.radius,
                offset: [
                  (local.offset[0] * drawn.radius[0]) / local.radius[0],
                  (local.offset[1] * drawn.radius[1]) / local.radius[1],
                ],
              },
            });
          } else if (aiming && area) {
            // Keep the source sample inside the selected part during a large gesture.
            const dx = end.x - area.center.x,
              dy = end.y - area.center.y;
            const scale = Math.max(1, Math.hypot(dx / area.radius[0], dy / area.radius[1]) / 0.65);
            if (Math.hypot(dx * box.width, dy * box.height) >= 1)
              save(area, [dx / scale, dy / scale]);
          } else if (visibleArea) {
            if (tool === 'nod') save(drawn, [0, drawn.radius[1] * 0.17]);
            else {
              setBounds(drawn);
              setCursor(drawn.center);
            }
          } else setCursor(undefined);
        }}
      >
        {area && (
          <path
            className="puppet-protected"
            fillRule="evenodd"
            d={`M0 0H1V1H0Z M${area.center.x - area.radius[0]} ${area.center.y}a${area.radius[0]} ${area.radius[1]} 0 1 0 ${2 * area.radius[0]} 0a${area.radius[0]} ${area.radius[1]} 0 1 0 ${-2 * area.radius[0]} 0Z`}
          />
        )}
        {area && (
          <ellipse cx={area.center.x} cy={area.center.y} rx={area.radius[0]} ry={area.radius[1]} />
        )}
        {area && tip && <line x1={area.center.x} y1={area.center.y} x2={tip.x} y2={tip.y} />}
        {area && tip && (
          <ellipse
            className="puppet-endpoint"
            cx={tip.x}
            cy={tip.y}
            rx={displaySize?.width ? 4 / displaySize.width : 0.006}
            ry={displaySize?.height ? 4 / displaySize.height : 0.006}
          />
        )}
        {area && pivot && (
          <ellipse
            className="puppet-pivot"
            cx={area.center.x + pivot[0]}
            cy={area.center.y + pivot[1]}
            rx={displaySize?.width ? 5 / displaySize.width : 0.007}
            ry={displaySize?.height ? 5 / displaySize.height : 0.007}
            style={{ fill: 'none' }}
          >
            <title>Neck pivot</title>
          </ellipse>
        )}
      </svg>
      {hintHost && hint ? createPortal(hint, hintHost) : hint}
    </>
  );
}
