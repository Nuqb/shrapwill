import path from 'node:path';
import { compileScript, scriptText } from './source-script-compiler.mjs';

const channels = { Speed: 'hostSpeed', Strength: 'hostPower', Gradual: 'hostGradual' };
const optionalTaps = `vec2 delta = clamp(dir * host_strength, vec2(-0.15), vec2(0.15));
    if (hostRGB || hostBlur) {
      vec4 sum = vec4(0.);
      int taps = hostBlur ? 8 : 1;
      for (int i=0; i<8; ++i) {
        if (i>=taps) break;
        vec2 p = sampleUV + delta * (float(i)/float(taps) - 0.5)*float(hostBlur)*0.05;
        vec2 shift = hostRGB ? delta*0.1 : vec2(0.);
        vec4 c = shakeTap(p);
        c.r = shakeTap(p + shift).r;
        c.b = shakeTap(p - shift).b;
        sum += vec4(c.rgb*c.a,c.a);
      }
      return vec4(sum.rgb/max(0.000001,sum.a),sum.a/float(taps));
    }
    return INPUT(sampleUV);`;

export function effectControls(entry, origins) {
  if (entry.family !== 'effect' || !entry.defaults || entry.controls) return entry;
  const names = Object.keys(channels).filter(
    (n) => Number.isFinite(entry.defaults[n]) && entry.defaults[n] >= 0 && entry.defaults[n] <= 100,
  );
  let passes = entry.passes;
  const host = entry.sources?.find((s) => s.sourceFile.endsWith('.effect'));
  if (
    names.length &&
    host &&
    !/\bGLEffect\s*\(/.test(scriptText(path.join(origins, host.sourceFile))) &&
    !entry.textures?.length &&
    entry.adaptations.some((a) => a.includes('compiled the original host script'))
  ) {
    const script = scriptText(path.join(origins, host.sourceFile));
    const params = Object.entries(entry.defaults).map(([NAME, DEFAULT]) => ({
      NAME,
      DEFAULT,
      TYPE: new RegExp('#define param_' + NAME + ' -?\\d+$', 'm').test(entry.preamble)
        ? 'int'
        : 'float',
    }));
    try {
      const compiled = compileScript({
        script,
        body: entry.body,
        config: { NAME: entry.name, PARAMS: params },
        adjustable: names,
      });
      if (compiled.passes.length === passes.length)
        passes = compiled.passes.map((stage) => ({
          ...stage,
          body: entry.preamble + '\n' + stage.body,
        }));
    } catch (error) {
      // Recipes with fixed resource counts retain their original graph and direct shader controls.
      if (error.name !== 'CompileError' && !error.reason) throw error;
    }
  }
  const active = (passes?.map((p) => p.body).join('\n') || entry.body)
    .replace(/^#define param_\w+ [+-]?[\d.]+\s*$/gm, '')
    .replace(/\/\/[^\n]*/g, '');
  const controls = names.filter((name) =>
    new RegExp('(?:PREFIX\\(\\s*' + name + '\\s*\\)|\\bparam_' + name + '\\b)').test(active),
  );
  const taps =
    entry.body.includes('return INPUT(sampleUV);') && /\bvec2\s+dir\s*=/.test(entry.body);
  if (taps)
    for (const name of ['RGB_Separate', 'Motion_Blur'])
      if (name in entry.defaults) controls.push(name);
  if (!controls.length) return entry;
  const tune = (body) => {
    if (controls.includes('Gradual') && body.includes('smoothstep(0., gradual,'))
      body = body.replace(
        /float smooth_intensity\s*=/,
        'float smooth_intensity = gradual <= 0.0 ? 1.0 :',
      );
    body = body.replaceAll('float random = PREFIX(Random);', 'int random = int(PREFIX(Random));');
    for (const name of controls.filter((n) => n in channels))
      body = body.replace(
        new RegExp('^(#define param_' + name + ' )(-?[0-9.]+)$', 'gm'),
        (_, prefix, literal) => {
          const fn = literal.includes('.') ? 'float' : 'int';
          return (
            prefix +
            '(' +
            channels[name] +
            ' < 0.0 ? ' +
            literal +
            ' : ' +
            fn +
            '(' +
            channels[name] +
            '))'
          );
        },
      );
    if (taps && body.includes('return INPUT(sampleUV);'))
      body =
        'vec4 shakeTap(vec2 p){if(hostTransparentEdges && (any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.)))))return vec4(0.);return INPUT(p);}\n' +
        body.replace('return INPUT(sampleUV);', optionalTaps);
    return body;
  };
  return {
    ...entry,
    controls,
    body: tune(entry.body),
    preamble: tune(entry.preamble),
    ...(passes ? { passes: passes.map((p) => ({ ...p, body: tune(p.body) })) } : {}),
  };
}

// Direct shader parameters use the bounds and units supplied with their preset.
// An internal stage can redeclare the same parameter name for a different purpose.
export function directControls(entry, params) {
  if (entry.family !== 'effect' || entry.status !== 'shader' || !params?.length) return entry;
  const stages = entry.passes?.map((p) => p.body) ?? [entry.preamble + '\n' + entry.body];
  const knobs = [];
  const bound = (s, n) =>
    !s.includes('#undef param_' + n + '\n') &&
    new RegExp('PREFIX\\(\\s*' + n + '\\s*\\)').test(s.replace(/\/\/[^\n]*/g, ''));
  for (const p of params) {
    if (
      knobs.length >= 8 ||
      p.UIType === 'NoShow' ||
      !/^[A-Za-z_]\w*$/.test(p.NAME) ||
      p.NAME in channels ||
      ['RGB_Separate', 'Motion_Blur'].includes(p.NAME)
    )
      continue;
    if (
      !['float', 'int', 'double'].includes(p.TYPE) ||
      ![p.MIN, p.MAX, p.DEFAULT].every(Number.isFinite) ||
      p.MIN >= p.MAX ||
      p.DEFAULT < p.MIN ||
      p.DEFAULT > p.MAX ||
      !stages.some((s) => bound(s, p.NAME))
    )
      continue;
    knobs.push({
      name: p.NAME,
      min: p.MIN,
      max: p.MAX,
      value: p.DEFAULT,
      step: p.TYPE === 'int' || p.MAX - p.MIN >= 100 ? 1 : p.MAX - p.MIN >= 10 ? 0.1 : 0.01,
    });
  }
  if (!knobs.length) return entry;
  const tune = (code, context) =>
    knobs.reduce((s, k, i) => {
      if (!bound(context, k.name)) return s;
      return s.replace(
        new RegExp('^(#define param_' + k.name + ' )(-?[\\d.]+)$', 'm'),
        (_, prefix, v) => {
          const type = v.includes('.') ? 'float' : 'int';
          return (
            prefix +
            '(hostKnobs[' +
            i +
            '] < -1.e19 ? ' +
            v +
            ' : ' +
            type +
            '(clamp(hostKnobs[' +
            i +
            '],float(' +
            k.min +
            '),float(' +
            k.max +
            '))))'
          );
        },
      );
    }, code);
  return {
    ...entry,
    knobs,
    preamble: tune(entry.preamble, entry.body),
    ...(entry.passes
      ? { passes: entry.passes.map((p) => ({ ...p, body: tune(p.body, p.body) })) }
      : {}),
  };
}

/** A preset can expose a shorter scale or omit one of the usual numeric controls. */
export function controlLimits(entry, params) {
  if (!entry.controls || !params) return entry;
  const controlLimits = {};
  const controls = entry.controls.filter(
    (name) => params.find((p) => p.NAME === name)?.UIType !== 'NoShow',
  );
  for (const p of params) {
    if (
      !controls.includes(p.NAME) ||
      !(p.NAME in channels) ||
      !Number.isFinite(p.MIN) ||
      !Number.isFinite(p.MAX)
    )
      continue;
    if (p.MIN !== 0 || p.MAX !== 100)
      controlLimits[p.NAME] = [p.MIN, p.MAX, p.TYPE === 'int' || p.MAX - p.MIN >= 100 ? 1 : 0.01];
  }
  return { ...entry, controls, ...(Object.keys(controlLimits).length ? { controlLimits } : {}) };
}
