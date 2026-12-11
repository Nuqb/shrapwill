import type { OriginalProgram } from './registry';
import sampling from './motion-sampling.json' with { type: 'json' };
import letterbox from './letterbox.json' with { type: 'json' };

type Features = { animated: boolean; spatial: boolean; offerLoop: boolean };
const capabilities = new WeakMap<OriginalProgram, Features>();
const variants = new WeakMap<OriginalProgram, OriginalProgram>();
const clock =
  /\b(?:u_global_time|u_current_pos|param_global_time|param_current_pos|host_curve[1-6])\b|PREFIX\(\s*(?:global_time|current_pos)\s*\)/;

function pictureStages(recipe: OriginalProgram) {
  const stages = recipe.passes?.length ? recipe.passes : [{ body: recipe.body, inputs: [0] }];
  const scene: boolean[] = [];
  return stages.map((stage) => {
    const slots = stage.inputs
      .map((input, i) => ((input < 0 ? scene[-input - 1] : input < 2) ? i + 1 : 0))
      .filter(Boolean);
    scene.push(slots.length > 0);
    return { stage, slots };
  });
}

type FunctionBody = { name: string; params: string; body: string };

// Inspect reachable functions. Generated shaders frequently include a library of
// helpers for other modes, including blur and distortion in plain color passes.
function reachableCode(source: string) {
  const definitions = new Map<string, FunctionBody[]>();
  const outside: string[] = [];
  const decl = /\b(?:void|bool|float|int|[bi]?vec[234]|mat[234])\s+(\w+)\s*\(([^;{}]*)\)\s*\{/g;
  let end = 0;
  for (let match; (match = decl.exec(source)); ) {
    outside.push(source.slice(end, match.index));
    let i = decl.lastIndex,
      depth = 1;
    for (; i < source.length && depth; i++) {
      if (source[i] === '{') depth++;
      if (source[i] === '}') depth--;
    }
    const fn = { name: match[1], params: match[2], body: source.slice(decl.lastIndex, i - 1) };
    const list = definitions.get(fn.name) ?? [];
    list.push(fn);
    definitions.set(fn.name, list);
    end = decl.lastIndex = i;
  }
  outside.push(source.slice(end));
  const globals = outside.join('\n');
  const pending = ['FUNCNAME', ...Array.from(globals.matchAll(/\b(\w+)\s*\(/g), (m) => m[1])];
  const visited = new Set<string>();
  const functions: FunctionBody[] = [];
  while (pending.length) {
    const name = pending.pop()!;
    if (visited.has(name)) continue;
    visited.add(name);
    for (const fn of definitions.get(name) ?? []) {
      functions.push(fn);
      for (const call of fn.body.matchAll(/\b(\w+)\s*\(/g)) pending.push(call[1]);
    }
  }
  return { globals, functions };
}

function movesPicture(fn: FunctionBody, slots: number[], samplers: Set<string>) {
  const coord = /\bvec2\s+(\w+)/.exec(fn.params)?.[1];
  if (!coord) return false;
  const neutral = new Set([coord]);
  const assignments = new Map<string, string[]>();
  for (const m of fn.body.matchAll(/\b(\w+)(\.[xystrg]{1,4})?\s*([+*/-]?=)(?!=)\s*([^;]+);/g)) {
    const values = assignments.get(m[1]) ?? [];
    values.push(!m[2] && m[3] === '=' ? m[4].trim() : '');
    assignments.set(m[1], values);
  }
  if (assignments.has(coord)) neutral.delete(coord);
  for (const [name, values] of assignments) {
    if (values.every((v) => neutral.has(v))) neutral.add(name);
  }
  for (const sample of fn.body.matchAll(/\b(\w+)\s*\((?=\s*([^(),]*)([(),]))/g)) {
    const input = /^INPUT([1-8]?)$/.exec(sample[1]);
    if (input ? !slots.includes(Number(input[1] || 1)) : !samplers.has(sample[1])) continue;
    if (sample[3] === '(' || !neutral.has(sample[2].trim())) return true;
  }
  return false;
}

// Only suppress Loop when every clock read is demonstrably periodic. Authored
// envelopes and unknown expressions keep the repeat option.
function unboundedClock(code: string) {
  let uses = code.replace(
    /PREFIX\(\s*(global_time|current_pos)\s*\)|\b(?:u_global_time|u_current_pos|param_global_time|param_current_pos)\b/g,
    'elapsedClock',
  );
  const aliases = ['elapsedClock'];
  uses = uses.replace(/\bfloat\s+(\w+)\s*=\s*elapsedClock\s*;/g, (_, name) => {
    aliases.push(name);
    return '';
  });
  const time = '\\b(?:' + aliases.join('|') + ')\\b';
  // A period derived from the clip length is a one-shot normalized animation.
  uses = uses.replace(
    /\bfloat\s+(\w+)\s*=\s*(?:PREFIX\(\s*(?:total_time|total_len)\s*\)|u_total_time)\s*;/g,
    (declaration, name) =>
      new RegExp('\\b' + name + '\\b', 'g')[Symbol.match](uses)?.length === 1 ? '' : declaration,
  );
  if (
    /\b(?:u_total_time|u_total_len|param_total_time|param_total_len|host_curve[1-6])\b|PREFIX\(\s*(?:total_time|total_len)\s*\)/.test(
      uses,
    )
  )
    return false;
  const periodic = new RegExp(
    '\\b(?:mod|sin|cos|fract)\\s*\\(\\s*' +
      time +
      '(?:\\s*[*/]\\s*(?:[\\d.]+|[a-zA-Z_]\\w*))?\\s*[,)]',
    'g',
  );
  if (!periodic.test(uses)) return false;
  return !new RegExp(time).test(uses.replace(periodic, ''));
}

export function effectCapabilities(recipe?: OriginalProgram): Features {
  if (!recipe) return { animated: false, spatial: false, offerLoop: false };
  if (recipe.kind === letterbox.kind) return { animated: true, spatial: false, offerLoop: true };
  const cached = capabilities.get(recipe);
  if (cached) return cached;
  const changingTextures = (recipe.textures ?? []).filter(
    (t) =>
      t.frame === undefined &&
      t.timing !== 'fixed' &&
      (t.files.length > 1 || (t.frameCount ?? 0) > 1 || t.format === 'video'),
  );
  let animated = !!recipe.curves?.length || changingTextures.length > 0;
  let offerLoop =
    !!recipe.curves?.length ||
    changingTextures.some((t) => !(t.timing === 'lightning' || (t.timing === 'fps' && t.loop)));
  let spatial = false;
  for (const { stage, slots } of pictureStages(recipe)) {
    const source = recipe.passes?.length ? stage.body : recipe.preamble + '\n' + stage.body;
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const { globals, functions } = reachableCode(code);
    const timingCode = [globals, ...functions.map((fn) => fn.body)].join('\n');
    if (clock.test(timingCode)) {
      animated = true;
      offerLoop ||= !unboundedClock(timingCode);
    }
    const samplers = new Set(
      functions.filter((fn) => /\bINPUT[1-8]?\s*\(/.test(fn.body)).map((fn) => fn.name),
    );
    spatial ||= functions.some((fn) => movesPicture(fn, slots, samplers));
  }
  const dedicated = recipe.body.includes('hostMotionSign');
  const result = {
    animated: animated || dedicated,
    offerLoop,
    spatial: dedicated || (animated && spatial),
  };
  capabilities.set(recipe, result);
  return result;
}

function wrapStage(body: string, slots: number[]) {
  if (!slots.length) return body;
  const taps = slots.map((slot) =>
    sampling.slot.replaceAll('INPUTN', 'INPUT' + slot).replaceAll('TapN', 'Tap' + slot),
  );
  return [sampling.header, ...taps, body, sampling.footer].join('\n');
}

export function motionVariant(recipe: OriginalProgram, enabled: boolean) {
  if (!enabled || recipe.body.includes('hostMotionSign') || !effectCapabilities(recipe).spatial)
    return recipe;
  const cached = variants.get(recipe);
  if (cached) return cached;
  const passes = pictureStages(recipe).map(({ stage, slots }) => ({
    ...stage,
    body: wrapStage(stage.body, slots),
  }));
  const result = recipe.passes?.length
    ? { ...recipe, passes }
    : { ...recipe, body: passes[0].body };
  variants.set(recipe, result);
  return result;
}
