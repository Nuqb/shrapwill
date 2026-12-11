import type { Clip, MediaAsset } from '../../types';
import { waveformLevels, type Span } from './clipArtwork';

/** Pixel width of one waveform bar, gap included. */
const STEP = 2;

/** Mirrored peak waveform for the visible part of a clip, drawn at pixel scale. */
export function Waveform({
  asset,
  clip,
  span,
  ppf,
  fps,
}: {
  asset: MediaAsset;
  clip: Clip;
  span: Span;
  ppf: number;
  fps: number;
}) {
  const levels = waveformLevels({ asset, clip, ppf, fps }, span, STEP);
  if (!levels.length) return null;
  const width = levels.length * STEP;
  // Bars grow from a centre line; a floor keeps silence visible as a thin line.
  const d = levels
    .map((level, i) => {
      const half = Math.max(0.5, level * 50);
      return `M${i * STEP},${50 - half}h${STEP - 0.6}v${half * 2}h${-(STEP - 0.6)}z`;
    })
    .join('');
  return (
    <svg
      className="waveform"
      style={{ left: span.from, width }}
      viewBox={`0 0 ${width} 100`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={d} fill="currentColor" />
    </svg>
  );
}
