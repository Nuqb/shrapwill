// Identifies how a script picks image-sequence frames over time. Recipes describe this
// declaratively: a fixed frame, frames spread over (part of) the clip, or a fixed rate.
import { evaluate } from './ir-eval.mjs';
import { unsupported } from './values.mjs';

const hosts = [
  { fps: 30, total: 3 },
  { fps: 25, total: 5 },
  { fps: 24, total: 2 },
];

function samples(frame) {
  return hosts.map(({ fps, total }) => {
    const rows = [];
    for (let i = 0; i <= Math.round(total * fps); i++) {
      const time = i / fps;
      const uniforms = {
        u_global_time: time,
        u_total_time: total,
        u_frame_rate: fps,
        originalResolution: [1920, 1080],
      };
      rows.push({ time, total, index: Math.trunc(evaluate(frame, uniforms)) });
    }
    return rows;
  });
}

// A boundary landing within rounding error of an integer may go either way.
const floors = (x) => [Math.floor(x), Math.floor(x + 1e-4), Math.floor(x - 1e-4)];
const models = {
  progress:
    (count, span) =>
    ({ time, total }) =>
      floors(Math.min(time / total, 1) * span).map((value) =>
        Math.min(count - 1, Math.max(0, value)),
      ),
  loop:
    (count, rate) =>
    ({ time }) =>
      floors(time * rate).map((value) => ((value % count) + count) % count),
  hold:
    (count, rate) =>
    ({ time }) =>
      floors(time * rate).map((value) => Math.min(count - 1, Math.max(0, value))),
};
const matches = (runs, model) =>
  runs.every((rows) => rows.every((row) => model(row).includes(row.index)));

/**
 * Plain JSON form of an expression for `timing: 'expression'` (evaluated like
 * ir-eval.mjs with u_global_time, u_total_time, u_frame_rate, originalResolution).
 */
export function serializeExpression(node) {
  const { op, type } = node;
  const result = { op, type };
  for (const key of ['value', 'name', 'o', 'fn', 'comps'])
    if (node[key] !== undefined) result[key] = node[key];
  for (const key of ['a', 'b', 'c']) if (node[key]) result[key] = serializeExpression(node[key]);
  if (node.args) result.args = node.args.map(serializeExpression);
  return result;
}

/** Frames advanced per second, from the wrapped index sequence of the first host. */
function rateEstimates(rows, count) {
  let unwrapped = 0;
  let previous = rows[0].index;
  for (const row of rows.slice(1)) {
    unwrapped += row.index >= previous ? row.index - previous : row.index + count - previous;
    previous = row.index;
  }
  const time = rows.at(-1).time;
  const estimate = (unwrapped + rows[0].index) / time;
  const candidates = new Set([Math.round(estimate), Math.round(estimate * 1000) / 1000]);
  for (let delta = -0.02; delta <= 0.02; delta += 0.0005)
    candidates.add(Math.round((estimate + delta) * 10000) / 10000);
  return [...candidates].filter((rate) => rate > 0);
}

/**
 * {frame} for a constant index; {timing: 'progress', span} for frames spread over the
 * clip (index = min(floor(progress * span), count - 1)); {timing: 'fps', fps, loop} for a
 * fixed rate. Anything else is unsupported.
 */
export function fitFrameTiming(frame, count) {
  if (frame.op === 'const') return { frame: Math.trunc(frame.value) };
  const expression = serializeExpression(frame);
  const serialized = JSON.stringify(expression);
  if (serialized.includes('"name":"hostSpeed"')) {
    if (serialized.length > 20000) throw unsupported('unsupported-script:sequence-timing');
    return { timing: 'expression', expression };
  }
  const runs = samples(frame);
  if (runs.flat().some((row) => !(row.index >= 0 && row.index < count)))
    throw unsupported('unsupported-script:sequence-index-out-of-range');
  // The hosts' default: frames spread evenly over the clip.
  if (matches(runs, models.progress(count, count))) return { timing: 'progress' };
  const span = runs[0].at(-1).index;
  for (const candidate of [span, span + 1])
    if (candidate >= 1 && matches(runs, models.progress(count, candidate)))
      return { timing: 'progress', span: candidate };
  for (const rate of rateEstimates(runs[1], count)) {
    if (matches(runs, models.loop(count, rate))) return { timing: 'fps', fps: rate, loop: true };
    if (matches(runs, models.hold(count, rate))) return { timing: 'fps', fps: rate, loop: false };
  }
  // Other schedules keep the exact frame expression for hosts to evaluate per frame.
  if (serialized.length <= 20000) return { timing: 'expression', expression };
  const error = unsupported('unsupported-script:sequence-timing');
  error.frame = frame;
  error.detail =
    runs
      .map((rows) =>
        rows
          .slice(-10)
          .map((row) => row.index)
          .join(','),
      )
      .join(' | ') + ` count ${count}`;
  throw error;
}
