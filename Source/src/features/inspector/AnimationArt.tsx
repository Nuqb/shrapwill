import { useEffect, useRef } from 'react';
import { defaults } from '../../types';
import { animationAt } from '../preview/animation';
import { KeyframeArt } from './KeyframeArt';

type Props = {
  id: string;
  name: string;
  area: string;
  active: boolean;
  textSample: boolean;
};

const slots: Record<string, string> = {
  'Keyframe Presets': 'keyframe',
  In: 'inPreset',
  Out: 'outPreset',
  Loop: 'loopPreset',
  Combo: 'comboPreset',
};

function animationSample(node: SVGGElement, id: string, area: string) {
  // Keyframe presets and combos run across the whole sample clip.
  const whole = area === 'Keyframe Presets' || area === 'Combo';
  const key = slots[area] ?? 'outPreset';
  const sample = {
    start: 0,
    duration: 120,
    props: {
      ...defaults,
      animation: {
        keyframe: '',
        inPreset: '',
        outPreset: '',
        frames: 60,
        [key]: id,
      },
    },
  };
  return (progress: number) => {
    const frame = whole ? progress * 120 : (area === 'Out' ? 60 : 0) + progress * 60;
    const m = animationAt(sample, frame);
    node.setAttribute(
      'transform',
      `translate(${50 + m.x * 100} ${32 + m.y * 64}) rotate(${m.rotation}) scale(${m.scaleX} ${m.scaleY})`,
    );
    node.setAttribute('opacity', String(m.opacity));
  };
}

export function AnimationArt({ id, name, area, active, textSample }: Props) {
  const picture = useRef<SVGGElement>(null);
  const keyframe = area === 'Keyframe Presets';
  useEffect(() => {
    const node = picture.current;
    if (!node || !id) return;
    const draw = animationSample(node, id, area);
    draw(0.5);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (keyframe && (!active || reducedMotion)) {
      node.setAttribute('transform', 'translate(50 32)');
      node.setAttribute('opacity', '1');
    }
    if (!active || reducedMotion) return;
    let request = 0;
    const start = performance.now();
    const animate = (now: number) => {
      // Hold the final pose briefly before repeating, only while the card is active.
      draw(Math.min(1, ((now - start) % 1800) / 1400));
      request = requestAnimationFrame(animate);
    };
    request = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(request);
  }, [id, area, keyframe, active]);
  return (
    <svg
      viewBox="0 0 100 64"
      aria-hidden="true"
      className={'animation-preset-art' + (keyframe ? ' keyframe-preset-art' : '')}
    >
      {!id ? (
        <g fill="none" stroke="#9ba5ac" strokeWidth="1.2">
          <circle cx="50" cy="32" r="17" />
          <path d="m38 20 24 24" />
        </g>
      ) : keyframe ? (
        <KeyframeArt name={name} picture={picture} />
      ) : (
        <g ref={picture}>
          {textSample ? (
            <text fill="white" textAnchor="middle" dominantBaseline="central" fontSize="21">
              ABCD
            </text>
          ) : (
            <rect x="-17" y="-11" width="34" height="22" fill="#77838d" stroke="#e1e5e8" />
          )}
        </g>
      )}
    </svg>
  );
}
