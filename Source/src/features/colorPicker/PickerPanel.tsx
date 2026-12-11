import { useState } from 'react';
import { GradientAngle } from './GradientAngle';
import { ColorControls } from './ColorControls';
import { GradientBar } from './GradientBar';
import { GradientSwatches, Swatches } from './Swatches';
import { TextureGrid } from './TextureGrid';
import { newGradient, type Paint } from './paint';

const tabs = { solid: 'Solid color', gradient: 'Gradient', texture: 'Texture' };
export function PickerPanel({
  paint,
  rich,
  update,
}: {
  paint: Paint;
  rich: boolean;
  update: (p: Paint, recent?: string) => void;
}) {
  const [mode, setMode] = useState<keyof typeof tabs>(paint.fill?.kind ?? 'solid');
  const [index, setIndex] = useState(0);
  const gradient = paint.fill?.kind === 'gradient' ? paint.fill : newGradient(paint.color);
  const stop = Math.min(index, gradient.stops.length - 1);
  const color = mode === 'gradient' ? gradient.stops[stop].color : paint.color;
  function choose(hex: string) {
    if (mode === 'gradient')
      update(
        {
          ...paint,
          fill: {
            ...gradient,
            stops: gradient.stops.map((s, i) => (i === stop ? { ...s, color: hex } : s)),
          },
        },
        hex,
      );
    else update({ ...paint, color: hex, fill: rich ? { kind: 'solid' } : undefined }, hex);
  }
  function switchMode(next: keyof typeof tabs) {
    setMode(next);
    if (next === mode) return;
    if (next === 'solid' && paint.fill?.kind !== 'solid')
      update({ ...paint, fill: { kind: 'solid' } });
    if (next === 'gradient' && paint.fill?.kind !== 'gradient') {
      setIndex(0);
      update({ ...paint, fill: gradient });
    }
  }
  return (
    <div className={'cp-panel cp-' + mode + '-mode'}>
      <div className="cp-tabs cp-modes">
        {(rich ? (['solid', 'gradient', 'texture'] as const) : (['solid'] as const)).map((k) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => switchMode(k)}>
            {tabs[k]}
          </button>
        ))}
      </div>
      {mode === 'texture' ? (
        <TextureGrid
          active={paint.fill?.kind === 'texture' ? paint.fill.image : undefined}
          choose={(image) => update({ ...paint, fill: { kind: 'texture', image } })}
        />
      ) : (
        <>
          {mode === 'gradient' && (
            <GradientBar
              gradient={gradient}
              index={stop}
              select={setIndex}
              change={(fill) => update({ ...paint, fill })}
            />
          )}
          <ColorControls
            color={color}
            choose={choose}
            opacity={mode === 'solid' ? paint.opacity : undefined}
            setOpacity={(opacity) => update({ ...paint, opacity })}
          />
          {mode === 'gradient' && (
            <GradientAngle
              angle={gradient.angle}
              change={(angle) => update({ ...paint, fill: { ...gradient, angle } })}
            />
          )}
          {mode === 'gradient' ? (
            <GradientSwatches
              value={gradient}
              choose={(fill) => {
                setIndex(0);
                update({ ...paint, fill });
              }}
            />
          ) : (
            <Swatches color={color} choose={choose} />
          )}
        </>
      )}
    </div>
  );
}
