import { Trash2 } from 'lucide-react';
import { clamp, gradientCss, sampleGradient, type Gradient } from './paint';
type Props = {
  gradient: Gradient;
  index: number;
  select: (index: number) => void;
  change: (value: Gradient) => void;
};
export function GradientBar({ gradient, index, select, change }: Props) {
  const { stops } = gradient;
  function move(i: number, pos: number) {
    const position = clamp(pos, stops[i - 1]?.position ?? 0, stops[i + 1]?.position ?? 1);
    change({ ...gradient, stops: stops.map((s, j) => (j === i ? { ...s, position } : s)) });
  }
  function add(position: number) {
    if (stops.length >= 12) return;
    const stop = { position, color: sampleGradient(gradient, position) };
    const next = [...stops, stop].sort((a, b) => a.position - b.position);
    select(next.indexOf(stop));
    change({ ...gradient, stops: next });
  }
  function remove() {
    if (stops.length <= 2) return;
    select(Math.min(index, stops.length - 2));
    change({ ...gradient, stops: stops.filter((_, i) => i !== index) });
  }
  return (
    <div className="cp-gradient">
      <div
        className="cp-rail"
        style={{ background: gradientCss(gradient, 0) }}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const r = e.currentTarget.getBoundingClientRect();
          add(clamp((e.clientX - r.left) / r.width));
        }}
      >
        {stops.map((s, i) => (
          <button
            type="button"
            key={i}
            role="slider"
            aria-label={'Gradient stop ' + (i + 1)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(s.position * 100)}
            className={i === index ? 'selected' : ''}
            style={{ left: s.position * 100 + '%', background: s.color }}
            onFocus={() => select(i)}
            onPointerDown={(e) => {
              select(i);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const r = e.currentTarget.parentElement!.getBoundingClientRect();
              move(i, (e.clientX - r.left) / r.width);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Delete') {
                remove();
                e.preventDefault();
              } else if (e.key === 'Insert') {
                add((s.position + (stops[i + 1]?.position ?? 1)) / 2);
                e.preventDefault();
              } else if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
                move(i, s.position + (e.key === 'ArrowRight' ? 0.01 : -0.01));
                e.preventDefault();
              }
            }}
          />
        ))}
      </div>
      <button
        type="button"
        className="cp-icon"
        disabled={stops.length <= 2}
        aria-label="Delete gradient stop"
        onClick={remove}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
