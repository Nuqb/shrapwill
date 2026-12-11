// Converts stored keyframe curves into template keyframes.
//
// Stored curves are {keyframeSets: [{_time, _value, Interpolation, _leftDerivative,
// _rightDerivative}]} with times in clip seconds. Interpolation 1 is linear, 6 holds and 7 is
// a cubic curve whose derivatives are value units per second. Other eased codes store
// normalized handles; they become smooth curves with flat tangents (an approximation).
import { finite, parseJson, round } from './units.mjs';

const LINEAR = 1;
const HOLD = 6;
const CUBIC = 7;
/** Some designs store keyframes on an absolute timeline that starts one hour in. */
const HOUR = 3600;

function interpolation(code) {
  if (code === LINEAR) return 'linear';
  if (code === HOLD) return 'hold';
  return 'bezier';
}

/** Raw keyframe sets from a curve object or its JSON text; empty when absent. */
export function keyframeSets(curve) {
  const value = parseJson(typeof curve === 'object' && curve?.parameter ? curve.parameter : curve);
  return Array.isArray(value?.keyframeSets) ? value.keyframeSets : [];
}

/**
 * Template keyframes for one channel.
 * `map(value)` converts a stored value; `slope` scales derivatives the same way;
 * `offset` is the layer start in template seconds.
 */
export function convertKeyframes(sets, { map = (v) => v, slope = 1, offset = 0, end = Infinity }) {
  if (sets.length < 2) return [];
  const shift = finite(sets[0]._time) >= HOUR ? HOUR : 0;
  const keys = [];
  for (const set of sets) {
    const time = round(offset + finite(set._time) - shift, 5);
    if (time < 0 || time > end || (keys.length && time <= keys.at(-1).time)) continue;
    const code = Number(set.Interpolation);
    const key = {
      time,
      value: round(map(finite(set._value)), 6),
      interpolation: interpolation(code),
    };
    if (code === CUBIC) {
      key.inSlope = round(finite(set._leftDerivative) * slope, 6);
      key.outSlope = round(finite(set._rightDerivative) * slope, 6);
    }
    keys.push(key);
  }
  const constant = keys.every((key) => key.value === keys[0]?.value);
  return keys.length >= 2 && !constant ? keys : [];
}
