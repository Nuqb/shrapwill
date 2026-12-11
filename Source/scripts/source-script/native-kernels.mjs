// Host-implemented multi-pass effects. Their GLSL kernels ship with the installation but
// the pass structure lives in the closed host; these follow the recreated adapters in
// source-stage-kernels.mjs (dual Kawase blur, bloom, beam eclosion, direction blur).
import { kernel } from '../source-stage-kernels.mjs';
import { binary, call, construct, convert, float, int } from './ir.mjs';
import { bodymovin, bodymovinGuid } from './ae-bodymovin.mjs';

const scaled = (size, factor) => ({
  w: call('max', [
    int(1),
    convert(call('floor', [binary('*', convert(size.w, 'float'), float(factor))]), 'int'),
  ]),
  h: call('max', [
    int(1),
    convert(call('floor', [binary('*', convert(size.h, 'float'), float(factor))]), 'int'),
  ]),
});
const widthOf = (size) => convert(size.w, 'float');
const heightOf = (size) => convert(size.h, 'float');

function addStage(run, source, values, inputs, size, extra = {}) {
  return run.graph.addStage({
    shader: source,
    values: run.shaderValues(values, source.source),
    inputs,
    size,
    ...extra,
  });
}
function shaderSource(name) {
  const { body } = kernel(name);
  return { name, source: body };
}

/** DualKawaseBlur: uIterations down passes, then as many up passes. */
function dualKawase(run, { fg }) {
  const source = shaderSource('DualKawaseBlur');
  const count = run.values.get('uIterations');
  if (count?.op === 'sel') return variableDualKawase(run, fg, source, count);
  const iterations = run.constantValue('uIterations', 2);
  if (!(iterations >= 1 && iterations <= 8))
    return run.unsupported('unsupported-script:blur-iterations');
  let previous = run.context.filterNode(fg, run);
  const view = { uViewSizeWidth: widthOf(run.size), uViewSizeHeight: heightOf(run.size) };
  for (let k = 0; k < iterations; k++) {
    const values = new Map(Object.entries({ ...view, calLayer: int(0), curIteration: int(k) }));
    previous = addStage(run, source, values, [previous], scaled(run.size, 2 ** -(k + 1)));
  }
  for (let k = 0; k < iterations; k++) {
    const values = new Map(Object.entries({ ...view, calLayer: int(1), curIteration: int(k) }));
    const factor = 2 ** (k + 1 - iterations);
    previous = addStage(
      run,
      source,
      values,
      [previous],
      factor === 1 ? run.size : scaled(run.size, factor),
    );
  }
  return previous;
}

// A host curve can select a different pyramid depth each frame. Keep each
// downsample and bypass the deeper branch at the corresponding upsample.
function maxDepth(value) {
  if (value.op === 'sel') return Math.max(maxDepth(value.a), maxDepth(value.b));
  return value.op === 'const' && Number.isInteger(value.value) && value.value >= 0
    ? value.value
    : Infinity;
}

function variableDualKawase(run, fg, source, count) {
  const levels = maxDepth(count);
  if (levels > 8) return run.unsupported('unsupported-script:blur-iterations');
  const downs = [run.context.filterNode(fg, run)];
  for (let k = 0; k < levels; k++) {
    const values = new Map([
      ['calLayer', int(0)],
      ['curIteration', int(k)],
    ]);
    downs.push(addStage(run, source, values, [downs[k]], scaled(run.size, 2 ** -(k + 1))));
  }
  let result = downs.at(-1);
  for (let k = levels - 1; k >= 0; k--) {
    const shader = {
      ...source,
      source: source.source.replace(
        'vec4 FUNCNAME(vec2 tc) {',
        'vec4 FUNCNAME(vec2 tc) { if (PREFIX(uIterations) <= ' + k + ') return INPUT2(tc);',
      ),
    };
    const values = new Map([
      ['calLayer', int(1)],
      ['curIteration', binary('-', count, int(k + 1))],
    ]);
    result = addStage(
      run,
      shader,
      values,
      [result, downs[k]],
      k ? scaled(run.size, 2 ** -k) : run.size,
    );
  }
  return result;
}

/** Bloom: `layers` half-size downsamples with rgba16f targets, then upsampled sums. */
function bloom(run, { fg }) {
  const source = shaderSource('Bloom');
  const layers = run.constantValue('layers', 6);
  if (!(layers >= 1 && layers <= 8)) return run.unsupported('unsupported-script:bloom-layers');
  const input = run.context.filterNode(fg, run);
  const sized = (factor) => {
    const size = scaled(run.size, factor);
    return { source_width: convert(size.w, 'float'), source_height: convert(size.h, 'float') };
  };
  const downs = [];
  let previous = input;
  for (let level = 1; level <= layers; level++) {
    const values = new Map(
      Object.entries({ ...sized(2 ** (1 - level)), downsample: int(1), upsample: int(0) }),
    );
    previous = addStage(run, source, values, [previous], scaled(run.size, 2 ** -level), {
      format: 'rgba16f',
    });
    downs.push(previous);
  }
  for (let level = layers - 1; level >= 0; level--) {
    const values = new Map(
      Object.entries({ ...sized(2 ** (-level - 1)), downsample: int(0), upsample: int(1) }),
    );
    const base = level ? downs[level - 1] : input;
    const size = level ? scaled(run.size, 2 ** -level) : run.size;
    previous = addStage(run, source, values, [base, previous], size, { format: 'rgba16f' });
  }
  return previous;
}

/** Beam Eclosion: separable feather, vertical then horizontal, at the run size. */
function beam(run, { fg }) {
  const source = shaderSource('Beam Eclosion');
  const input = run.context.filterNode(fg, run);
  const defaults = {
    uChangeColor: int(0),
    color_r: int(255),
    color_g: int(255),
    color_b: int(255),
  };
  const pass = (horizontal, inputs) =>
    addStage(
      run,
      source,
      new Map(
        Object.entries({
          ...defaults,
          ...run.ownValues(['uChangeColor', 'color_r', 'color_g', 'color_b']),
          uHorizontal: int(horizontal),
        }),
      ),
      inputs,
      run.size,
    );
  return pass(1, [pass(0, [input])]);
}

/** Direction blur: one pass over the whole frame region. */
function directionBlur(run, { fg }) {
  const source = shaderSource('Direction_blur');
  const roi = construct('vec4', [float(0), float(0), float(1), float(1)]);
  return addStage(
    run,
    source,
    new Map([['orig_roi', roi]]),
    [run.context.filterNode(fg, run)],
    run.size,
  );
}

export const nativeKernels = new Map([
  ['5FCCB3C4-83CA-446A-ACCA-08BAE84893D4', dualKawase],
  ['D8450CCC-B075-43D2-BD5A-72E4A69C255C', bloom],
  ['C64ECC4D-F39E-77BB-673E-F9B7387C49FD', beam],
  ['3EA656B6-26DD-458D-86FC-411A58336FD4', directionBlur],
  [bodymovinGuid, bodymovin],
]);
