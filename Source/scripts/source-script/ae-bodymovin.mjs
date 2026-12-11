// The original host's "AE Bodymovin Json Node": draws an After Effects layout (one file
// per output aspect, chosen by the calling script) with the clip in its placeholder image.
// Each composition becomes one stage; aspects become selected alternatives. Recipes hold
// at most seven textures, so aspects whose media would not fit use the nearest layout.
import path from 'node:path';
import { binary, call, float, uniform } from './ir.mjs';
import { merge, stringCases, unsupported } from './values.mjs';
import { compositionSource } from './ae-glsl.mjs';
import {
  innerFrame,
  layerRecord,
  readLayout,
  transform,
  videoFrame,
  visible,
} from './ae-layout.mjs';
import { videoInfo } from './media.mjs';

export const bodymovinGuid = '7D320877-91E0-4B26-8C3F-15C177DC77DF';
/** Built-in host node: it has no program of its own. */
export const bodymovinDefinition = {
  guid: bodymovinGuid,
  name: 'AE Bodymovin Json Node',
  conf: `host:${bodymovinGuid}`,
  defaults: new Map(),
  strings: new Map(),
  textures: [],
};

const textureBudget = 7; // eight recipe inputs, one of them the clip
const stageBudget = 24;
const mediaPattern = /\.(png|jpe?g|mp4|mov|webm)$/i;

/** [condition, layout file] alternatives the calling script chose between. */
function layoutChoices(run) {
  const json = run.prefixes.get('JsonPath');
  if (!json) throw unsupported('requires-parameters:JsonPath');
  const folder = run.prefixes.get('FilterPath');
  const base = folder?.kind === 'string' ? folder.v : '';
  // An empty path is the variable's initial value, left only where every branch assigns.
  const cases = stringCases(json).filter(([, text]) => text);
  if (!cases.length) throw unsupported('requires-parameters:JsonPath');
  return cases.map(([when, text]) => [
    when,
    path.isAbsolute(text) ? path.normalize(text) : path.join(base, text),
  ]);
}

/** Media files and compositions a layout draws, for the recipe budgets. */
function layoutCost(layout) {
  const assets = new Map((layout.assets ?? []).map((asset) => [asset.id, asset]));
  const files = new Set();
  let stages = 0;
  const visit = (layers) => {
    stages += 1;
    for (const layer of layers) {
      const asset = assets.get(layer.refId);
      if (asset?.layers) visit(asset.layers);
      else if (asset?.p && mediaPattern.test(asset.p)) {
        const record = layerRecord(layer, assets, layout);
        if (record.exists) files.add(record.file);
      }
    }
  };
  visit(layout.layers);
  return { files, stages };
}

const aspectOf = (layout) => layout.w / layout.h;

/** Layout used for each choice: its own when the budgets allow, else the nearest kept one. */
function chooseLayouts(choices) {
  const layouts = new Map();
  for (const [, file] of choices) if (!layouts.has(file)) layouts.set(file, readLayout(file));
  const files = [...layouts.keys()];
  // The first choice (widest) and the final fallback (tallest) first, then the rest.
  const order = [...new Set([files[0], files.at(-1), ...files])];
  const kept = [];
  const used = new Set();
  let stages = 0;
  for (const file of order) {
    const cost = layoutCost(layouts.get(file));
    const union = new Set([...used, ...cost.files]);
    const fits = union.size <= textureBudget && stages + cost.stages + kept.length <= stageBudget;
    if (!fits && kept.length) continue;
    if (!fits) throw unsupported('unsupported-script:layout-too-large');
    kept.push(file);
    cost.files.forEach((item) => used.add(item));
    stages += cost.stages;
  }
  const nearest = (file) => {
    const aspect = aspectOf(layouts.get(file));
    const distance = (other) => Math.abs(Math.log(aspectOf(layouts.get(other)) / aspect));
    return kept.reduce((best, other) => (distance(other) < distance(best) ? other : best));
  };
  return choices.map(([when, file]) => [
    when,
    layouts.get(kept.includes(file) ? file : nearest(file)),
  ]);
}

/** Composition frame of the root layout: the layout's span stretched over the clip. */
function rootFrame(layout) {
  const progress = call('clamp', [
    binary('/', uniform('u_global_time'), uniform('u_total_time')),
    float(0),
    float(1),
  ]);
  const span = layout.op - layout.ip;
  return call('min', [
    binary('+', float(layout.ip), binary('*', progress, float(span))),
    float(layout.op - 0.001),
  ]);
}

class LayoutDrawing {
  constructor(run, layout, clip) {
    this.run = run;
    this.layout = layout;
    this.clip = clip;
    this.assets = new Map((layout.assets ?? []).map((asset) => [asset.id, asset]));
  }
  /** Input node and sampling mode for one layer at composition frame `f`. */
  source(record, f, comp) {
    if (record.kind === 'solid') return { source: 'solid' };
    if (record.kind === 'comp') {
      const node = this.composition(record.comp.layers, {
        width: record.width,
        height: record.height,
        f: innerFrame(record, f),
      });
      return { node, source: 'premultiplied' };
    }
    if (!record.exists) {
      if (record.kind !== 'image') throw unsupported('unsupported-script:layout-missing-media');
      return { node: this.clip, source: 'straight' };
    }
    if (record.kind === 'image') {
      const texture = this.run.context.fileTexture(record.file, false);
      return {
        node: { f: 'texture', group: texture.key, frame: float(0), count: 1 },
        source: 'straight',
      };
    }
    return this.video(record, f, comp);
  }
  video(record, f, comp) {
    const texture = this.run.context.fileTexture(record.file, true);
    const info = videoInfo(record.file);
    const rate = info.fps > 0 && this.layout.fr > 0 ? info.fps / this.layout.fr : 1;
    const frame = videoFrame(record, f, { count: texture.count, rate });
    const node = { f: 'texture', group: texture.key, frame, count: texture.count };
    // Videos twice as tall as their composition's shape carry coverage in the lower half.
    const stacked = Math.abs(info.height - (2 * info.width * comp.height) / comp.width) <= 2;
    return { node, source: stacked ? 'stacked' : 'opaque' };
  }
  /** One stage drawing a composition's layers (listed top first) at frame `f`. */
  composition(layers, { width, height, f }) {
    const inputs = [];
    const values = new Map();
    const drawn = [];
    for (const layer of [...layers].reverse()) {
      if (layer.hd) continue;
      const record = layerRecord(layer, this.assets, this.layout);
      const { node, source } = this.source(record, f, { width, height });
      let slot = -1;
      if (node) {
        slot = inputs.indexOf(node);
        if (slot < 0) slot = inputs.push(node) - 1;
      }
      const k = drawn.length;
      const parts = transform(layer, f);
      values.set(`L${k}_on`, visible(record, f));
      values.set(`L${k}_a`, parts.anchor);
      values.set(`L${k}_p`, parts.position);
      values.set(`L${k}_s`, parts.scale);
      values.set(`L${k}_r`, parts.rotation);
      values.set(`L${k}_o`, parts.orientation);
      values.set(`L${k}_op`, parts.opacity);
      drawn.push({ ...record, source, slot });
    }
    if (inputs.length > 8) throw unsupported('unsupported-script:layout-inputs');
    const source = compositionSource({ layers: drawn, width, height });
    return this.run.graph.addStage({
      shader: { name: 'AE layout', source },
      values,
      inputs,
      size: this.run.size,
      definition: bodymovinDefinition.name,
    });
  }
  draw() {
    const { layout } = this;
    return this.composition(layout.layers, {
      width: layout.w,
      height: layout.h,
      f: rootFrame(layout),
    });
  }
}

/** Native kernel: the layout for the output aspect, drawn over a transparent frame. */
export function bodymovin(run, { fg }) {
  const clip = run.context.filterNode(fg, run);
  const choices = chooseLayouts(layoutChoices(run));
  const nodes = new Map();
  const nodeFor = (layout) => {
    if (!nodes.has(layout)) nodes.set(layout, new LayoutDrawing(run, layout, clip).draw());
    return nodes.get(layout);
  };
  let result;
  for (const [when, layout] of [...choices].reverse()) {
    const node = nodeFor(layout);
    result = result
      ? merge(when, { kind: 'filter', node }, { kind: 'filter', node: result }).node
      : node;
  }
  return result;
}
