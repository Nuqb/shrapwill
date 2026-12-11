import { hasVideoEffect } from '../library/videoEffects';
import { flushSync } from 'react-dom';
import { useRef, useState } from 'react';
import type { Clip } from '../../types';
import { portedShader } from '../preview/ported/registry';
import { useTimeline } from './context';

type Range = [number, number];

export function EffectRange({ clip, locked }: { clip: Clip; locked: boolean }) {
  const { ppf, edit, onSelected, tool } = useTimeline();
  const [draft, setDraft] = useState<Range>();
  const drag = useRef<{ x: number; range: Range } | null>(null);
  const props = clip.props;
  if (!hasVideoEffect(props)) return null;
  const [a, b] = props.effectRange ?? [0, clip.duration];
  const range: Range = draft ?? [
    Math.max(0, Math.min(clip.duration, a)),
    Math.max(0, Math.min(clip.duration, b)),
  ];
  const label = portedShader(props.originalEffect)?.name || 'Video effect';
  const resized = (edge: number, base: Range, delta: number): Range =>
    edge === 0
      ? [Math.max(0, Math.min(base[1] - 1, base[0] + delta)), Math.max(1, base[1])]
      : [
          Math.min(clip.duration - 1, base[0]),
          Math.min(clip.duration, Math.max(base[0] + 1, base[1] + delta)),
        ];
  const commit = (next: Range) => {
    if (next[0] !== range[0] || next[1] !== range[1] || draft)
      void edit({ type: 'properties', id: clip.id, props: { ...props, effectRange: next } });
  };
  return (
    <div
      className="clip-effect-range"
      style={{ left: range[0] * ppf, width: (range[1] - range[0]) * ppf }}
      title={label}
    >
      <button
        type="button"
        className="effect-name"
        aria-label={'Edit ' + label}
        disabled={tool !== 'select'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          flushSync(() => onSelected([clip.id]));
          window.dispatchEvent(new CustomEvent('inspect-clip-effect', { detail: clip.id }));
        }}
      >
        {label}
      </button>
      {tool === 'select' &&
        ([0, 1] as const).map((edge) => (
          <button
            key={edge}
            type="button"
            className={edge ? 'end' : 'start'}
            disabled={locked}
            aria-label={edge ? 'Trim effect end' : 'Trim effect start'}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, range };
              onSelected([clip.id]);
            }}
            onPointerMove={(e) => {
              if (drag.current)
                setDraft(
                  resized(edge, drag.current.range, Math.round((e.clientX - drag.current.x) / ppf)),
                );
            }}
            onPointerUp={(e) => {
              if (!drag.current) return;
              const delta = Math.round((e.clientX - drag.current.x) / ppf);
              if (delta) commit(resized(edge, drag.current.range, delta));
              drag.current = null;
              setDraft(undefined);
            }}
            onLostPointerCapture={() => {
              drag.current = null;
              setDraft(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                drag.current = null;
                setDraft(undefined);
                e.stopPropagation();
              }
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              e.preventDefault();
              e.stopPropagation();
              commit(resized(edge, range, e.key === 'ArrowLeft' ? -1 : 1));
            }}
          />
        ))}
    </div>
  );
}
