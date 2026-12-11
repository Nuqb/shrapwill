#!/usr/bin/env node
// Read-only statistics over downloaded title packs, used to plan the layered title importer.
// Usage: node scripts/source-title-probe.mjs [titleRoot] [--json]
// Never writes to the title root and never fetches remote preview URLs.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { titleRoot } from './source-paths.mjs';

const args = process.argv.slice(2);
const root = args.find((arg) => !arg.startsWith('--')) ?? titleRoot;
const asJson = args.includes('--json');

const counters = {
  packs: 0,
  formats: new Map(),
  clipTypes: new Map(),
  layerKinds: new Map(),
  inAnimations: new Map(),
  outAnimations: new Map(),
  animationTypes: new Map(),
  effectIds: new Map(),
  keyframedParams: new Map(),
  interpolations: new Map(),
  blendModes: new Map(),
  mediaExtensions: new Map(),
  textRunsPerLayer: new Map(),
  textFeatures: new Map(),
  layersPerPack: new Map(),
  xmlClassIds: new Map(),
  failures: [],
};

const bump = (map, key, amount = 1) => map.set(key, (map.get(key) ?? 0) + amount);
const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

function packDataFile(packDir) {
  for (const name of ['data.json', 'data.xml']) {
    const direct = join(packDir, 'Data', name);
    if (existsSync(direct)) return direct;
  }
  for (const variant of ['16_9', 'All']) {
    for (const name of ['data.json', 'data.xml']) {
      const nested = join(packDir, variant, 'Data', name);
      if (existsSync(nested)) return nested;
    }
  }
  return null;
}

function recordKeyframes(name, keyframeText) {
  const value = typeof keyframeText === 'string' ? parseJson(keyframeText) : keyframeText;
  const sets = value?.keyframeSets;
  if (!Array.isArray(sets) || sets.length === 0) return;
  bump(counters.keyframedParams, name);
  for (const key of sets) bump(counters.interpolations, String(key.Interpolation ?? 'none'));
}

function recordEffects(clip) {
  for (const chain of clip.effectChainList ?? []) {
    for (const effect of chain.effectList ?? []) {
      const builtIn = String(effect.id ?? '').startsWith('video/');
      bump(counters.effectIds, builtIn ? effect.id : `${effect.id} (${effect.display ?? '?'})`);
      for (const param of effect.paramList ?? []) {
        const frames = param.fxParam?.keyFrame ?? param.keyFrame ?? param.fxParam?.keyframe;
        if (frames) recordKeyframes(`${effect.display ?? effect.id}.${param.name}`, frames);
      }
    }
  }
}

function recordPip(clip) {
  const pip = typeof clip.pipBuf === 'string' ? parseJson(clip.pipBuf) : null;
  if (!pip) return;
  bump(counters.blendModes, String(pip.BlendMode ?? 0));
  if (pip.OpacityKeyFrame) recordKeyframes('pip.Opacity', pip.OpacityKeyFrame);
}

function recordText(clip) {
  const script = parseJson(clip.scriptBuf ?? '');
  if (!script) return;
  const runs = script.TextData ?? [];
  bump(counters.textRunsPerLayer, String(runs.length));
  if (script.Gradient?.Enable) bump(counters.textFeatures, 'gradient');
  if (script.Glow?.enable) bump(counters.textFeatures, 'glow');
  if (script.Background?.Enable) bump(counters.textFeatures, 'background');
  if (script.Curve?.Enable) bump(counters.textFeatures, 'curve');
  if (script.Layout?.Angle) bump(counters.textFeatures, 'angle');
  for (const run of runs) {
    if (run.Border?.Enable) bump(counters.textFeatures, 'border');
    if (run.Shadow?.Enable) bump(counters.textFeatures, 'shadow');
    if (run.Basic?.Effect) bump(counters.textFeatures, `basicEffect:${run.Basic.Effect}`);
    if (run.CharSpace) bump(counters.textFeatures, 'charSpace');
    if (run.LineSpace) bump(counters.textFeatures, 'lineSpace');
  }
}

function recordAnimation(map, animation) {
  if (!animation || typeof animation !== 'object' || animation.type === undefined) return;
  bump(counters.animationTypes, String(animation.type));
  const id = animation.stringParam || animation.name || `type:${animation.type}`;
  bump(map, `${id}${animation.name ? ` (${animation.name})` : ''}`);
}

function layerKind(clip) {
  if (clip.scriptBuf) return 'text';
  if (clip.filename) {
    const ext = clip.filename.split('.').pop().toLowerCase();
    bump(counters.mediaExtensions, ext);
    return clip.alphaFilename ? 'media+alpha' : 'media';
  }
  if (clip.subTimeline) return 'group';
  return `other:${clip.type}`;
}

function walkClips(node, onClip) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkClips(item, onClip);
    return;
  }
  if (Array.isArray(node.clipList)) for (const clip of node.clipList) onClip(clip);
  for (const value of Object.values(node)) walkClips(value, onClip);
}

function probeJson(text) {
  const data = parseJson(text);
  if (!data) throw new Error('invalid JSON');
  let layers = 0;
  walkClips(data, (clip) => {
    layers += 1;
    bump(counters.clipTypes, String(clip.type));
    bump(counters.layerKinds, layerKind(clip));
    recordAnimation(counters.inAnimations, clip.inAnimation);
    recordAnimation(counters.outAnimations, clip.outAnimation);
    recordEffects(clip);
    recordPip(clip);
    recordText(clip);
  });
  bump(counters.layersPerPack, String(layers));
}

function probeXml(text) {
  let layers = 0;
  for (const match of text.matchAll(/key="REFCLSID" type="GUID" value="([^"]+)"/g)) {
    bump(counters.xmlClassIds, match[1]);
    layers += 1;
  }
  for (const match of text.matchAll(/value="%TemplatePath%\/[^"]+\.([A-Za-z0-9]+)"/g)) {
    bump(counters.mediaExtensions, match[1].toLowerCase());
  }
  if (text.includes('Text.Section.CaptionData')) bump(counters.layerKinds, 'xml-text');
  bump(counters.layersPerPack, String(layers));
}

function probePack(name) {
  const file = packDataFile(join(root, name));
  if (!file) {
    counters.failures.push(`${name}: no data file`);
    return;
  }
  counters.packs += 1;
  const format = file.endsWith('.json') ? 'json' : 'xml';
  bump(counters.formats, format);
  const text = readFileSync(file, 'utf8');
  try {
    if (format === 'json') probeJson(text);
    else probeXml(text);
  } catch (error) {
    counters.failures.push(`${name}: ${error.message}`);
  }
}

const sorted = (map, limit = 40) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);

function report() {
  const sections = Object.entries(counters).filter(([, value]) => value instanceof Map);
  if (asJson) {
    const out = { packs: counters.packs, failures: counters.failures };
    for (const [name, map] of sections) out[name] = Object.fromEntries(sorted(map, 200));
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  console.log(`Packs scanned: ${counters.packs}`);
  for (const [name, map] of sections) {
    console.log(`\n${name} (${map.size} distinct)`);
    for (const [key, count] of sorted(map)) console.log(`  ${String(count).padStart(6)}  ${key}`);
  }
  console.log(`\nFailures: ${counters.failures.length}`);
  for (const failure of counters.failures.slice(0, 20)) console.log(`  ${failure}`);
}

const packs = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
for (const pack of packs) probePack(pack.name);
report();
