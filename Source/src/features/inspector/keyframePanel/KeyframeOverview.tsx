import type { KeyedProperty, KeyframeEase, Keyframes } from '../../../types';
import { curveOf } from '../../preview/easing';
import { CurveGallery } from './CurveGallery';
import { keyedProperties, valueAt } from '../../preview/keyframes';
import { keyedPropertyInfo } from '../../keyframes/properties';
import { Checkbox } from '../../fields/Checkbox';

/** A small picture of one property's values over the clip. */
function Sparkline({
  keys,
  length,
  color,
}: {
  keys: Keyframes[KeyedProperty];
  length: number;
  color: string;
}) {
  const values = Array.from({ length: 33 }, (_, n) => valueAt(keys, (n / 32) * length) ?? 0);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = high - low || 1;
  const points = values.map((v, n) => `${(n / 32) * 96 + 2},${22 - ((v - low) / span) * 18}`);
  return (
    <svg className="keyframe-sparkline" viewBox="0 0 100 26" aria-hidden="true">
      <path d={`M${points.join('L')}`} style={{ stroke: color }} />
    </svg>
  );
}

/** Every keyed property of the clip; picking one opens its first change. */
export function KeyframeOverview({
  keys,
  length,
  autoStart,
  onOpen,
  onAutoStart,
  clipCurve,
  defaultCurve,
  disabled,
  onClipCurve,
}: {
  keys: Keyframes | undefined;
  /** Clip length in seconds. */
  length: number;
  autoStart: boolean;
  onOpen: (property: KeyedProperty) => void;
  onAutoStart: (on: boolean) => void;
  /** The curve all changes share, 'mixed', or null without changes. */
  clipCurve: KeyframeEase | 'mixed' | null;
  /** The curve new keyframes take. */
  defaultCurve: KeyframeEase;
  disabled: boolean;
  onClipCurve: (ease: KeyframeEase) => void;
}) {
  const keyed = keyedProperties.filter((property) => keys?.[property]?.length);
  return (
    <div className="keyframe-overview">
      {keyed.length ? (
        <ul>
          {keyed.map((property) => {
            const info = keyedPropertyInfo[property];
            const count = keys![property]!.length;
            return (
              <li key={property}>
                <button
                  type="button"
                  disabled={count < 2}
                  title={count < 2 ? 'Add a second keyframe to shape the change' : undefined}
                  onClick={() => onOpen(property)}
                >
                  <i style={{ background: info.color }} />
                  <span>{info.label}</span>
                  <small>{count === 1 ? '1 key' : `${count} keys`}</small>
                  <Sparkline keys={keys![property]} length={length} color={info.color} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="keyframe-empty">No keyframes on this clip.</p>
      )}
      <Checkbox
        className="keyframe-auto-start"
        title="Changing a property after the clip start animates it from its starting value"
        checked={autoStart}
        onChange={onAutoStart}
      >
        Auto start keyframes
      </Checkbox>
      <section className="clip-curve">
        <h4>Curve for the whole clip</h4>
        <p>Every change on this clip, and keyframes you add later, use this curve.</p>
        <CurveGallery
          current={
            clipCurve === 'mixed'
              ? { id: 'custom', name: 'Mixed' }
              : curveOf({ ease: clipCurve ?? defaultCurve })
          }
          saved={[]}
          disabled={disabled}
          onPick={(ease) => typeof ease === 'string' && onClipCurve(ease)}
          onForget={() => {}}
        />
      </section>
    </div>
  );
}
