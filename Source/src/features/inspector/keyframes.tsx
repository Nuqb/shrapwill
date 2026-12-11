import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import type { Clip, Keyframe, KeyedProperty, Properties } from '../../types';
import { curveOf, curvePath } from '../preview/easing';
import {
  keyedProperties,
  propertiesAt,
  propertyValue,
  removeKey,
  upsertKey,
  curveNewKey,
  writePropertiesAt,
} from '../preview/keyframes';
import { keyframeStore } from '../keyframes/keyframeStore';
import type { PropertyForm } from './InspectorFields';

/** The playhead as seen by one clip's keyframes. */
export type KeyframeCursor = {
  /** Clip-local seconds at the playhead, clamped to the clip. */
  at: number;
  /** Keys within this distance count as "at the playhead" (half a frame). */
  tolerance: number;
  /** Moves the playhead to a clip-local time. */
  seek: (seconds: number) => void;
  /** The clip these keys belong to, for opening them in the Keyframes tab. */
  clipId?: string;
};

export function keyframeCursor(
  clip: Clip,
  frame: number,
  fps: number,
  seekFrame: (frame: number) => void,
): KeyframeCursor {
  const length = clip.duration / fps;
  return {
    at: Math.max(0, Math.min(length, (frame - clip.start) / fps)),
    tolerance: 0.5 / fps,
    clipId: clip.id,
    seek: (seconds) => seekFrame(clip.start + Math.round(seconds * fps)),
  };
}

/**
 * Shows keyed properties at the playhead and turns edits of keyed properties
 * into keys at the playhead once a property has keyframes.
 */
export function keyframedForm(form: PropertyForm, cursor: KeyframeCursor): PropertyForm {
  const shown = propertiesAt(form.value, cursor.at);
  const write = (next: Properties) =>
    writePropertiesAt(form.value, shown, next, {
      ...cursor,
      autoStart: keyframeStore.get().autoStart,
      curve: keyframeStore.get().defaultCurve,
    });
  return {
    ...form,
    value: { ...shown, keyframes: form.value.keyframes },
    onChange: (next) => form.onChange(write(next)),
    onCommit: (next) => form.onCommit(write(next)),
  };
}

const near = (key: Keyframe, at: number, tolerance: number) => Math.abs(key.at - at) <= tolerance;

/** ◀ ◆ ▶: previous key, add/remove a key at the playhead, next key. */
export function KeyframeButtons({
  form,
  property,
  label,
  cursor,
  group,
}: {
  form: PropertyForm;
  property: KeyedProperty;
  label: string;
  cursor: KeyframeCursor;
  group?: KeyedProperty[];
}) {
  const properties = group ?? [property];
  const keys = properties
    .flatMap((name) => form.value.keyframes?.[name] ?? [])
    .sort((a, b) => a.at - b.at);
  const here = properties.every((name) =>
    form.value.keyframes?.[name]?.some((k) => near(k, cursor.at, cursor.tolerance)),
  );
  const previous = [...keys].reverse().find((k) => k.at < cursor.at - cursor.tolerance);
  const next = keys.find((k) => k.at > cursor.at + cursor.tolerance);
  const toggle = () => {
    let keyframes = form.value.keyframes;
    for (const name of properties) {
      keyframes = here
        ? removeKey(keyframes, name, cursor.at, cursor.tolerance)
        : curveNewKey(
            upsertKey(
              keyframes,
              name,
              cursor.at,
              propertyValue(form.value, name),
              cursor.tolerance,
            ),
            name,
            cursor.at,
            keyframeStore.get().defaultCurve,
          );
    }
    form.onCommit({ ...form.value, keyframes });
  };
  return (
    <span className={`keyframe-buttons ${keys.length ? 'keyed' : ''}`}>
      <button
        type="button"
        aria-label={`Previous ${label} keyframe`}
        title="Previous keyframe"
        disabled={form.disabled || !previous}
        onClick={() => previous && cursor.seek(previous.at)}
      >
        <ChevronLeft size={11} />
      </button>
      <button
        type="button"
        className={here ? 'keyframe-here' : ''}
        aria-label={here ? `Remove ${label} keyframe` : `Add ${label} keyframe`}
        aria-pressed={!!here}
        title={here ? 'Remove keyframe' : 'Add keyframe'}
        disabled={form.disabled}
        onClick={toggle}
      >
        <Diamond size={11} fill={here ? 'currentColor' : 'none'} />
      </button>
      <button
        type="button"
        aria-label={`Next ${label} keyframe`}
        title="Next keyframe"
        disabled={form.disabled || !next}
        onClick={() => next && cursor.seek(next.at)}
      >
        <ChevronRight size={11} />
      </button>
    </span>
  );
}

/**
 * The curve from the key at the playhead to the next key, as a small picture.
 * Clicking it opens that change in the Keyframes tab.
 */
export function KeyframeEase({
  form,
  cursor,
  properties = keyedProperties,
}: {
  form: PropertyForm;
  cursor: KeyframeCursor;
  properties?: KeyedProperty[];
}) {
  const entries = properties.flatMap((property) => {
    const list = form.value.keyframes?.[property] ?? [];
    const index = list.findIndex((k) => near(k, cursor.at, cursor.tolerance));
    return index >= 0 && index < list.length - 1 ? [{ property, index, key: list[index] }] : [];
  });
  if (!entries.length || !cursor.clipId) return null;
  const curve = curveOf(entries[0].key);
  const mixed = entries.some(({ key }) => curveOf(key).name !== curve.name);
  const open = () =>
    keyframeStore.focus(
      { clipId: cursor.clipId!, property: entries[0].property, index: entries[0].index },
      true,
    );
  return (
    <div className="inspector-labeled-field keyframe-ease">
      <span>Keyframe curve</span>
      <button type="button" className="curve-chip" title="Edit the curve" onClick={open}>
        <svg viewBox="0 0 28 18" aria-hidden="true">
          <path d={curvePath(curve, 28, 18, 3, 16)} />
        </svg>
        {mixed ? 'Mixed' : curve.name}
      </button>
    </div>
  );
}
