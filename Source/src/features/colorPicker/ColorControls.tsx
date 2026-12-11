import { Pipette } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { NumberField } from '../fields/NumberField';
import { clamp, hexOf, hsvHex, hsvOf, rgb, validHex } from './paint';

type Props = {
  color: string;
  choose: (hex: string) => void;
  opacity?: number;
  setOpacity: (alpha: number) => void;
};
type Dropper = new () => {
  open: (options: { signal: AbortSignal }) => Promise<{ sRGBHex: string }>;
};
function Eyedropper({ choose }: { choose: (hex: string) => void }) {
  const cancel = useRef<AbortController | null>(null);
  const fallback = useRef<HTMLInputElement>(null);
  useEffect(() => () => cancel.current?.abort(), []);
  async function sample() {
    const ctor = (window as Window & { EyeDropper?: Dropper }).EyeDropper;
    if (!ctor) {
      fallback.current?.click();
      return;
    }
    cancel.current?.abort();
    const controller = new AbortController();
    cancel.current = controller;
    try {
      const { sRGBHex } = await new ctor().open({ signal: controller.signal });
      if (!controller.signal.aborted) choose(sRGBHex);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError') && !controller.signal.aborted)
        fallback.current?.click();
    }
  }
  return (
    <>
      <button
        type="button"
        className="cp-icon"
        aria-label="Sample screen color"
        title="Sample screen color"
        onClick={() => void sample()}
      >
        <Pipette size={14} />
      </button>
      <input
        hidden
        ref={fallback}
        type="color"
        aria-label="System color sampler"
        onChange={(e) => choose(e.target.value)}
      />
    </>
  );
}
function ColorValue({ color, choose }: { color: string; choose: (hex: string) => void }) {
  const [format, setFormat] = useState('Hex'),
    [draft, setDraft] = useState<string | null>(null);
  const value = format === 'Hex' ? color.toUpperCase() : rgb(color).join(', ');
  function type(text: string) {
    setDraft(text);
    const hex = text.startsWith('#') ? text : '#' + text;
    if (format === 'Hex' && validHex(hex)) choose(hex.toLowerCase());
    if (format === 'RGB' && /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/.test(text)) {
      const values = text.split(',').map(Number);
      if (values.every((v) => v <= 255)) choose(hexOf(values));
    }
  }
  return (
    <>
      <select
        aria-label="Color notation"
        value={format}
        onChange={(e) => {
          setFormat(e.target.value);
          setDraft(null);
        }}
      >
        <option>Hex</option>
        <option>RGB</option>
      </select>
      <input
        aria-label="Color value"
        spellCheck={false}
        value={draft ?? value}
        onChange={(e) => type(e.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </>
  );
}
export function ColorControls({ color, choose, opacity, setOpacity }: Props) {
  const [local, setLocal] = useState(() => hsvOf(color));
  const hsv =
    hsvHex(local.h, local.s, local.v).toLowerCase() === color.toLowerCase() ? local : hsvOf(color);
  const change = (next: typeof hsv) => {
    setLocal(next);
    choose(hsvHex(next.h, next.s, next.v));
  };
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    change({
      ...hsv,
      s: clamp((e.clientX - r.left) / r.width),
      v: clamp(1 - (e.clientY - r.top) / r.height),
    });
  };
  return (
    <>
      <div
        className="cp-plane"
        role="group"
        aria-label="Saturation and brightness"
        tabIndex={0}
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e);
        }}
        onKeyDown={(e) => {
          const delta = 0.01 * (e.shiftKey ? 10 : 1);
          const axes: Record<string, [number, number]> = {
            ArrowLeft: [-delta, 0],
            ArrowRight: [delta, 0],
            ArrowUp: [0, delta],
            ArrowDown: [0, -delta],
          };
          if (axes[e.key]) {
            e.preventDefault();
            const [s, v] = axes[e.key];
            change({ ...hsv, s: clamp(hsv.s + s), v: clamp(hsv.v + v) });
          }
        }}
      >
        <i style={{ left: 100 * hsv.s + '%', top: 100 * (1 - hsv.v) + '%' }} />
      </div>
      <div className="cp-sliders">
        <Eyedropper choose={choose} />
        <div>
          <input
            type="range"
            className="cp-hue"
            aria-label="Hue"
            min={0}
            max={360}
            value={hsv.h}
            style={{ '--thumb': `hsl(${hsv.h} 100% 50%)` } as CSSProperties}
            onChange={(e) => change({ ...hsv, h: e.target.valueAsNumber })}
          />
          {opacity !== undefined && (
            <input
              type="range"
              className="cp-alpha"
              aria-label="Color opacity"
              min={0}
              max={100}
              value={Math.round(opacity * 100)}
              style={{ '--paint': color, '--thumb': color } as CSSProperties}
              onChange={(e) => setOpacity(e.target.valueAsNumber / 100)}
            />
          )}
        </div>
      </div>
      <div className="cp-values">
        <ColorValue color={color} choose={choose} />
        {opacity !== undefined && (
          <label className="cp-percent">
            <NumberField
              aria-label="Opacity percent"
              min={0}
              max={100}
              value={Math.round(opacity * 100)}
              onValue={(n) => setOpacity(n / 100)}
            />
            %
          </label>
        )}
      </div>
    </>
  );
}
