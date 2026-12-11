// Keyframed picture properties, evaluated with the same rules as the core
// `model::keyframes`: clip-local seconds, each key's curve toward the next key
// (see `easing.ts`), and the first/last value held outside the keys.
import type { Keyframe, KeyedProperty, KeyframeEase, Keyframes, Properties } from '../../types';
import { videoDefaults } from '../../types';
import { progress } from './easing';

export const keyedProperties: KeyedProperty[] = [
  'x',
  'y',
  'scale',
  'scaleY',
  'anchorX',
  'anchorY',
  'rotation',
  'cornerRadius',
  'motionBlur',
  'shutterPhase',
  'shutterSamples',
  'opacity',
  'effectSpeed',
  'effectPower',
  'effectGradual',
  'effectStrength',
  'gainDb',
];

function shutterProperty(
  key: KeyedProperty,
): key is 'motionBlur' | 'shutterPhase' | 'shutterSamples' {
  return key === 'motionBlur' || key === 'shutterPhase' || key === 'shutterSamples';
}
export function boundedKeyValue(property: KeyedProperty, value: number) {
  return property === 'motionBlur'
    ? Math.max(0, Math.min(1, value))
    : property === 'shutterPhase'
      ? Math.max(-360, Math.min(360, value))
      : property === 'shutterSamples'
        ? Math.round(Math.max(2, Math.min(32, value)))
        : value;
}

function storedValue(props: Properties, key: KeyedProperty) {
  return shutterProperty(key) ? props.video?.[key] : props[key];
}
export function setPropertyValue(props: Properties, key: KeyedProperty, value: number | undefined) {
  if (shutterProperty(key)) props.video = { ...videoDefaults, ...props.video, [key]: value };
  else Object.assign(props, { [key]: value });
}
export function propertyValue(props: Properties, property: KeyedProperty): number {
  if (property === 'scaleY') return props.scaleY ?? props.scale * (props.video?.heightScale ?? 1);
  const video = props.video;
  if (property === 'motionBlur') return video?.motionBlur ?? 0.5;
  if (property === 'shutterPhase')
    return (
      video?.shutterPhase ?? (video?.motionBlurEnabled ? -360 * (video.motionBlur ?? 0.5) : -90)
    );
  if (property === 'shutterSamples')
    return video?.shutterSamples ?? (video?.motionBlurEnabled ? 3 : 16);
  return props[property] ?? 0;
}

export function valueAt(keys: Keyframe[] | undefined, seconds: number): number | undefined {
  if (!keys?.length) return undefined;
  if (seconds <= keys[0].at) return keys[0].value;
  const last = keys.length - 1;
  if (last === 0 || !(seconds <= keys[last].at)) return keys[last].value;
  let low = 1;
  let high = last;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (seconds <= keys[mid].at) high = mid;
    else low = mid + 1;
  }
  const [a, b] = [keys[low - 1], keys[low]];
  return (
    a.value + (b.value - a.value) * progress(a, (seconds - a.at) / Math.max(1e-9, b.at - a.at))
  );
}

/** Static properties with keyed values substituted at clip-local `seconds`. */
export function propertiesAt(props: Properties, seconds: number): Properties {
  const keys = props.keyframes;
  if (!keys) return props;
  const next = { ...props };
  for (const property of keyedProperties) {
    const value = valueAt(keys[property], seconds);
    if (value === undefined) continue;
    setPropertyValue(next, property, boundedKeyValue(property, value));
  }
  return next;
}

/**
 * Apply playhead-local numeric edits while keeping the static values behind existing curves.
 * With `autoStart`, editing an unkeyed property away from the clip start animates it:
 * a smooth change from the old value at the start to the new value at the playhead.
 */
export function writePropertiesAt(
  original: Properties,
  shown: Properties,
  next: Properties,
  cursor: { at: number; tolerance: number; autoStart?: boolean; curve?: KeyframeEase },
): Properties {
  let keys = next.keyframes;
  const out = { ...next };
  for (const property of keyedProperties) {
    const changed =
      storedValue(next, property) !== storedValue(shown, property) &&
      (!shutterProperty(property) ||
        propertyValue(next, property) !== propertyValue(shown, property));
    if (!original.keyframes?.[property]?.length || !keys?.[property]?.length) {
      if (
        !changed ||
        !cursor.autoStart ||
        cursor.at <= cursor.tolerance ||
        keys?.[property]?.length
      )
        continue;
      const start: Keyframe = {
        at: 0,
        value: propertyValue(original, property),
        ease: cursor.curve || 'ease',
      };
      keys = {
        ...keys,
        [property]: [start, { at: cursor.at, value: propertyValue(next, property) }],
      };
    } else if (changed) {
      keys = upsertKey(keys, property, cursor.at, propertyValue(next, property), cursor.tolerance);
      keys = curveNewKey(keys, property, cursor.at, cursor.curve);
    }
    setPropertyValue(out, property, storedValue(original, property));
  }
  return { ...out, keyframes: keys };
}

/** The curve fields of a key, for copying onto a replacement key. */
export function curveFieldsOf(key: Keyframe | undefined): Pick<Keyframe, 'ease' | 'curve'> {
  if (!key?.ease) return {};
  return key.curve ? { ease: key.ease, curve: key.curve } : { ease: key.ease };
}

/** Inserts or replaces the key at `at` (within half a frame), keeping keys sorted. */
export function upsertKey(
  keys: Keyframes | undefined,
  property: KeyedProperty,
  at: number,
  value: number,
  tolerance: number,
): Keyframes {
  const list = (keys?.[property] ?? []).filter((k) => Math.abs(k.at - at) > tolerance);
  const previous = keys?.[property]?.find((k) => Math.abs(k.at - at) <= tolerance);
  list.push({ at, value, ...curveFieldsOf(previous) });
  list.sort((a, b) => a.at - b.at);
  return { ...keys, [property]: list };
}

/**
 * Gives the key at `at` and the key before it `curve` when they have none yet, so new
 * changes take the curve chosen for new keyframes. An empty curve changes nothing.
 */
export function curveNewKey(
  keys: Keyframes,
  property: KeyedProperty,
  at: number,
  curve: KeyframeEase | undefined,
): Keyframes {
  const list = keys[property];
  if (!curve || !list) return keys;
  const index = list.findIndex((key) => key.at >= at - 1e-6);
  if (index < 0) return keys;
  const touched = new Set([index - 1, index]);
  return {
    ...keys,
    [property]: list.map((key, n) => (touched.has(n) && !key.ease ? { ...key, ease: curve } : key)),
  };
}

/** Removes the key at `at`; drops the keyframe set when nothing remains. */
export function removeKey(
  keys: Keyframes | undefined,
  property: KeyedProperty,
  at: number,
  tolerance: number,
): Keyframes | undefined {
  const next = {
    ...keys,
    [property]: (keys?.[property] ?? []).filter((k) => Math.abs(k.at - at) > tolerance),
  };
  return keyedProperties.some((p) => next[p]?.length) ? next : undefined;
}
