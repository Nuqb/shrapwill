import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { Eye, EyeOff, Play, Pause, Hand, ZoomIn, ZoomOut } from 'lucide-react';
import { maxPuppetZoom, usePuppetViewport } from './usePuppetViewport';
import { maxPins, activeRig, type PuppetRig, type PuppetPin } from './rig';
import { MotionOverlay } from './MotionOverlay';
import { PinGuides } from './PinGuides';
import { CutoutGuide, CutoutTrace } from './CutoutTrace';
import { maxPinKeys, offsetAt, withKey } from './pose';
import { LocalMotionMap, type DrawingTool } from './LocalMotionMap';

type Props = {
  poseTime: number;
  autoKey: boolean;
  playingPoses: boolean;
  expanded: boolean;
  src: string;
  image: RefObject<HTMLImageElement | null>;
  pins: PuppetPin[];
  selected: number;
  disabled: boolean;
  select: (index: number) => void;
  change: (pins: PuppetPin[]) => void;
  loaded: (ready: boolean) => void;
  rig: PuppetRig;
  tool: DrawingTool | null;
  finishLocal: (pin: PuppetPin) => void;
  cancelLocal: () => void;
};
export function PinMap({
  poseTime,
  autoKey,
  playingPoses,
  expanded,
  src,
  image,
  pins,
  selected,
  disabled,
  select,
  change,
  loaded,
  rig,
  tool,
  finishLocal,
  cancelLocal,
}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const viewport = usePuppetViewport(expanded, image);
  const { setHand } = viewport;
  useEffect(() => {
    if (tool) setHand(false);
  }, [tool, setHand]);
  const [playing, setPlaying] = useState(false);
  const [guides, setGuides] = useState(true);
  const [error, setError] = useState('');
  const failed = useCallback(() => {
    setPlaying(false);
    setError('Motion preview is unavailable on this graphics device.');
  }, []);
  const animate = !tool && !disabled && playing && activeRig({ ...rig, pins });
  const connected = rig.preset === 'pose';
  const posing = connected && (autoKey || playingPoses) && !tool;
  const keying = posing && poseTime > 0;
  const aspect =
    image.current?.naturalWidth && image.current.naturalHeight
      ? image.current.naturalWidth / image.current.naturalHeight
      : 1;
  const [drag, setDrag] = useState<{
    index: number;
    x: number;
    y: number;
    id: number;
    grabX: number;
    grabY: number;
  } | null>(null);
  useEffect(() => setDrag(null), [pins]);
  const positions = posing
    ? pins.map((p) => {
        const { dx, dy } = offsetAt(p, poseTime, rig, aspect);
        return { ...p, x: p.x + dx, y: p.y + dy };
      })
    : pins;
  const focus = positions[selected];
  const draftPins =
    keying && drag
      ? pins.map((p, i) =>
          i === drag.index ? withKey(p, { time: poseTime, dx: drag.x - p.x, dy: drag.y - p.y }) : p,
        )
      : pins;
  function movePin(index: number, next: { x: number; y: number }) {
    const pin = pins[index];
    const moved = keying
      ? withKey(pin, { time: poseTime, dx: next.x - pin.x, dy: next.y - pin.y })
      : { ...pin, ...next };
    if (moved === pin) {
      setError(`This pin has ${maxPinKeys} keys. Delete a key before adding another.`);
      return;
    }
    change(pins.map((p, i) => (i === index ? moved : p)));
  }
  function point(e: PointerEvent, grabX = 0, grabY = 0) {
    const r = surface.current!.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    return {
      x: clamp((e.clientX - r.left - grabX) / r.width),
      y: clamp((e.clientY - r.top - grabY) / r.height),
    };
  }
  function add(e: PointerEvent) {
    if (
      disabled ||
      tool ||
      rig.preset === 'local' ||
      animate ||
      playingPoses ||
      !guides ||
      e.button !== 0 ||
      pins.length >= maxPins ||
      !image.current?.naturalWidth
    )
      return;
    change([
      ...pins,
      {
        label: 'Pin ' + (pins.length + 1),
        ...point(e),
        radius: 0.4,
        travel: 1,
        parent: connected && selected >= 0 && selected < pins.length ? selected : undefined,
      },
    ]);
    select(pins.length);
  }
  function finish(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    if (!disabled && e.type === 'pointerup') {
      const next = point(e, drag.grabX, drag.grabY);
      // An ordinary click selects a pin without moving its center to the pointer.
      if (drag.x !== positions[drag.index]?.x || drag.y !== positions[drag.index]?.y)
        movePin(drag.index, next);
    }
    setDrag(null);
  }
  return (
    <div className="puppet-stage">
      <div
        ref={viewport.frame}
        tabIndex={expanded ? 0 : undefined}
        aria-label={expanded ? 'Photo canvas' : undefined}
        className={'puppet-map-frame' + (expanded && viewport.hand ? ' hand-mode' : '')}
        {...viewport.handlers}
      >
        <div ref={surface} style={viewport.style} className="puppet-map" onPointerDown={add}>
          <img
            ref={image}
            src={src}
            crossOrigin="anonymous"
            alt="Photo pin map"
            draggable={false}
            onLoad={() => {
              viewport.loaded();
              loaded(true);
            }}
            onError={() => loaded(false)}
          />
          {(animate || (posing && !disabled && !error && activeRig({ ...rig, pins: draftPins }))) &&
            image.current && (
              <MotionOverlay
                time={connected ? poseTime : undefined}
                maxSide={expanded ? 2048 : 1024}
                rig={{ ...rig, pins: draftPins }}
                image={image.current}
                surface={surface}
                onError={failed}
              />
            )}
          {guides && focus && !animate && !tool && !connected && rig.preset !== 'local' && (
            <div
              className="puppet-radius"
              aria-hidden="true"
              style={{
                width: 200 * focus.radius * Math.min(1, 1 / aspect) + '%',
                left: 100 * (drag?.index === selected ? drag.x : focus.x) + '%',
                top: 100 * (drag?.index === selected ? drag.y : focus.y) + '%',
              }}
            />
          )}
          {guides && !animate && !tool && rig.preset !== 'local' && (
            <PinGuides
              connected={connected}
              pins={positions.map((pin, i) =>
                drag?.index === i ? { ...pin, x: drag.x, y: drag.y } : pin,
              )}
              selected={selected}
            />
          )}
          {guides && focus && !animate && !tool && pins[selected].cutout && (
            <CutoutGuide
              pin={pins[selected]}
              position={drag?.index === selected ? drag : focus}
              aspect={aspect}
            />
          )}
          {guides && focus && !animate && !tool && (
            <span
              className="puppet-pin-label"
              aria-hidden="true"
              style={{
                left: `clamp(40px, ${100 * (drag?.index === selected ? drag.x : focus.x)}%, calc(100% - 40px))`,
                top: 100 * (drag?.index === selected ? drag.y : focus.y) + '%',
                transform:
                  (drag?.index === selected ? drag.y : focus.y) < 0.12
                    ? 'translate(-50%, 12px)'
                    : 'translate(-50%, calc(-100% - 12px))',
              }}
            >
              {focus.label}
            </span>
          )}
          {guides &&
            !tool &&
            pins.map((pin, i) => {
              if (!disabled && rig.preset === 'local' && !pin.local) return null;
              const p = drag?.index === i ? drag : positions[i];
              const travel = animate ? pin.travel * rig.amount * 7.5 : 0;
              const localScale =
                animate && rig.preset === 'local' ? rig.amount * pin.travel * 100 : 0;
              const x =
                rig.preset === 'sway'
                  ? travel * Math.min(1, 1 / aspect)
                  : localScale * (pin.local?.offset[0] ?? 0);
              const y =
                rig.preset === 'bob'
                  ? travel * Math.min(1, aspect)
                  : localScale * (pin.local?.offset[1] ?? 0);
              return (
                <button
                  key={i}
                  className={
                    'puppet-pin' +
                    (i === selected ? ' selected' : '') +
                    ((connected ? !pin.keys?.length && !pin.cycle && !pin.local : pin.travel === 0)
                      ? ' fixed'
                      : '')
                  }
                  title={pin.label}
                  aria-label={pin.label + ' pin'}
                  aria-pressed={i === selected}
                  disabled={disabled || animate || playingPoses}
                  style={{
                    left:
                      animate && rig.preset === 'local' && pin.local?.nod
                        ? `calc(${p.x * 100}% + var(--nod-x-${i}, 0%))`
                        : `calc(${p.x * 100}% + var(--puppet-phase, 0) * ${x}%)`,
                    top:
                      animate && rig.preset === 'local' && pin.local?.nod
                        ? `calc(${p.y * 100}% + var(--nod-y-${i}, 0%))`
                        : `calc(${p.y * 100}% + var(--puppet-phase, 0) * ${y}%)`,
                  }}
                  onClick={() => select(i)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.button !== 0 || disabled) return;
                    select(i);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const rect = surface.current!.getBoundingClientRect();
                    setDrag({
                      index: i,
                      id: e.pointerId,
                      x: p.x,
                      y: p.y,
                      grabX: e.clientX - rect.left - p.x * rect.width,
                      grabY: e.clientY - rect.top - p.y * rect.height,
                    });
                  }}
                  onPointerMove={(e) => {
                    if (drag?.id === e.pointerId && (e.movementX || e.movementY))
                      setDrag({ ...drag, ...point(e, drag.grabX, drag.grabY) });
                  }}
                  onPointerUp={finish}
                  onPointerCancel={finish}
                  onLostPointerCapture={() => setDrag(null)}
                  onKeyDown={(e) => {
                    const moves: Record<string, [number, number]> = {
                      ArrowLeft: [-1, 0],
                      ArrowRight: [1, 0],
                      ArrowUp: [0, -1],
                      ArrowDown: [0, 1],
                    };
                    const move = moves[e.key];
                    if (!move) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = surface.current!.getBoundingClientRect();
                    const pixels = e.shiftKey ? 10 : 1;
                    const stepX = expanded ? pixels / rect.width : pixels * 0.005;
                    const stepY = expanded ? pixels / rect.height : pixels * 0.005;
                    movePin(i, {
                      x: Math.max(0, Math.min(1, p.x + move[0] * stepX)),
                      y: Math.max(0, Math.min(1, p.y + move[1] * stepY)),
                    });
                  }}
                />
              );
            })}
          {tool === 'cutout' && focus && !disabled && (
            <CutoutTrace
              pin={focus}
              host={viewport.frame.current}
              cancel={cancelLocal}
              finish={(cutout) => finishLocal({ ...pins[selected], cutout, local: undefined })}
            />
          )}
          {tool !== 'cutout' && !animate && !disabled && (
            <LocalMotionMap
              hintHost={expanded ? viewport.frame.current : null}
              displaySize={viewport.style}
              key={tool ?? 'rest'}
              tool={tool}
              pin={rig.preset === 'local' || connected ? focus : undefined}
              guides={guides}
              finish={finishLocal}
              cancel={cancelLocal}
            />
          )}
        </div>
      </div>
      <div className="puppet-stage-tools">
        {expanded && (
          <div className="puppet-navigation" aria-label="Canvas navigation">
            <button
              type="button"
              title="Pan photo (or middle-drag)"
              aria-label="Pan photo"
              aria-pressed={viewport.hand}
              onClick={() => viewport.setHand(!viewport.hand)}
            >
              <Hand size={15} />
            </button>
            <button
              type="button"
              title="Zoom out"
              aria-label="Zoom out"
              disabled={viewport.zoom <= 1}
              onClick={() => viewport.zoomAt(1 / Math.SQRT2)}
            >
              <ZoomOut size={16} />
            </button>
            <output title="Scroll to zoom around the pointer. Hold Space and drag to pan.">
              {Math.round(viewport.zoom * 100)}%
            </output>
            <button
              type="button"
              title="Zoom in"
              aria-label="Zoom in"
              disabled={viewport.zoom >= maxPuppetZoom}
              onClick={() => viewport.zoomAt(Math.SQRT2)}
            >
              <ZoomIn size={16} />
            </button>
            <button type="button" title="Fit entire photo" onClick={viewport.reset}>
              Fit
            </button>
          </div>
        )}
        {!connected && (
          <button
            type="button"
            aria-pressed={animate}
            disabled={!!tool || disabled || !activeRig({ ...rig, pins })}
            onClick={() => {
              setError('');
              setPlaying(!animate);
            }}
          >
            {animate ? <Pause size={13} /> : <Play size={13} />}
            {animate ? 'Pause motion' : 'Preview motion'}
          </button>
        )}
        <button
          type="button"
          aria-label={guides ? 'Hide pins' : 'Show pins'}
          title={guides ? 'Hide pins' : 'Show pins'}
          onClick={() => setGuides(!guides)}
        >
          {guides ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
      </div>
      {error && <p role="status">{error}</p>}
    </div>
  );
}
