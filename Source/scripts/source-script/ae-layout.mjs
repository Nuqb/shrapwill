// Reads the After Effects (Bodymovin) layout files clip motions ship per output aspect and
// turns layer properties into expression IR of the composition frame. Supported: image,
// video, solid and nested composition layers with 2D/3D transforms, opacity, closed masks
// and blend modes; anything else makes the pack unavailable with a named reason.
import fs from 'node:fs';
import path from 'node:path';
import { binary, call, construct, convert, float, int, select } from './ir.mjs';
import { unsupported } from './values.mjs';

const layerTypes = { 0: 'comp', 1: 'solid', 2: 'image', 9: 'video' };
const maskModes = new Set(['a', 's', 'i', 'n']);

/** Parsed layout file (UTF-8, optional byte order mark). */
export function readLayout(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch {
    throw unsupported('unsupported-script:missing-layout-file');
  }
  const data = JSON.parse(text);
  if (!(data.w > 0 && data.h > 0 && data.op > data.ip && Array.isArray(data.layers)))
    throw unsupported('unsupported-script:layout-format');
  return { ...data, file, folder: path.dirname(file) };
}

const asArray = (value) => (Array.isArray(value) ? value : [value]);
const component = (value, index) => {
  const list = asArray(value);
  return Number(list[Math.min(index, list.length - 1)] ?? 0);
};
const vector = (components) =>
  components.length === 1 ? components[0] : construct(`vec${components.length}`, components);

/** Cubic Bezier between p0 and p3 with control points p1, p2 at parameter s. */
function bezier([p0, p1, p2, p3], s) {
  const r = binary('-', float(1), s);
  const terms = [
    binary('*', binary('*', binary('*', r, r), r), float(p0)),
    binary('*', binary('*', binary('*', float(3), binary('*', r, r)), s), float(p1)),
    binary('*', binary('*', binary('*', float(3), r), binary('*', s, s)), float(p2)),
    binary('*', binary('*', binary('*', s, s), s), float(p3)),
  ];
  return terms.reduce((sum, term) => binary('+', sum, term));
}

function easing(key, index) {
  const o = key.o ?? { x: 0, y: 0 };
  const i = key.i ?? { x: 1, y: 1 };
  const points = [component(o.x, index), component(o.y, index)];
  points.push(component(i.x, index), component(i.y, index));
  return construct('vec4', points.map(float));
}

/** One keyframe segment's components at frame `f`. */
function segment(key, next, f, size) {
  const start = asArray(key.s);
  const end = asArray(key.e ?? next.s);
  if (key.h === 1) return Array.from({ length: size }, (_, d) => float(component(start, d)));
  const span = Math.max(next.t - key.t, 1e-6);
  const local = call('clamp', [
    binary('/', binary('-', f, float(key.t)), float(span)),
    float(0),
    float(1),
  ]);
  const eased = (d) => call('KeySpline', [easing(key, d), local]);
  const spatial = [...asArray(key.to ?? []), ...asArray(key.ti ?? [])].some((v) => v !== 0);
  return Array.from({ length: size }, (_, d) => {
    const [a, b] = [component(start, d), component(end, d)];
    if (spatial) {
      const to = component(key.to ?? [0], d);
      const ti = component(key.ti ?? [0], d);
      return bezier([a, a + to, b + ti, b], eased(0));
    }
    return binary('+', float(a), binary('*', float(b - a), eased(d)));
  });
}

/** A property (`{a, k}`) as IR of frame `f`, `size` components (missing ones are zero). */
export function property(prop, f, size, fallback = 0) {
  if (!prop) return vector(Array.from({ length: size }, () => float(fallback)));
  if (prop.x !== undefined) throw unsupported('unsupported-script:layout-expression');
  if (!prop.a) return vector(Array.from({ length: size }, (_, d) => float(component(prop.k, d))));
  const keys = prop.k;
  if (!Array.isArray(keys) || !keys.length || keys.some((k) => typeof k.t !== 'number'))
    throw unsupported('unsupported-script:layout-keyframes');
  const last = keys.at(-1);
  const lastValue = asArray(last.s ?? keys.at(-2)?.e ?? 0);
  let components = Array.from({ length: size }, (_, d) => float(component(lastValue, d)));
  for (let k = keys.length - 2; k >= 0; k--) {
    const values = segment(keys[k], keys[k + 1], f, size);
    const before = binary('<', f, float(keys[k + 1].t));
    components = components.map((value, d) => select(before, values[d], value));
  }
  return vector(components);
}

/** Position, with separated X/Y/Z dimensions when the layout splits them. */
function position(ks, f) {
  if (!ks.p?.s) return property(ks.p, f, 3);
  return construct('vec3', [
    property(ks.p.x, f, 1),
    property(ks.p.y, f, 1),
    property(ks.p.z, f, 1),
  ]);
}

/** Layer transform as IR: anchor, position, scale, rotation (x, y, z) and orientation. */
export function transform(layer, f) {
  const ks = layer.ks ?? {};
  if (layer.ao) throw unsupported('unsupported-script:layout-auto-orient');
  const rotation = layer.ddd
    ? construct('vec3', [property(ks.rx, f, 1), property(ks.ry, f, 1), property(ks.rz, f, 1)])
    : construct('vec3', [float(0), float(0), property(ks.r, f, 1)]);
  return {
    anchor: property(ks.a, f, 3),
    position: position(ks, f),
    scale: property(ks.s, f, 3, 100),
    rotation,
    orientation: layer.ddd ? property(ks.or, f, 3) : construct('vec3', [0, 0, 0].map(float)),
    opacity: binary('/', property(ks.o, f, 1, 100), float(100)),
  };
}

/** Closed mask outlines in layer pixels, flattened to polygons. */
export function masks(layer) {
  return (layer.masksProperties ?? []).map((mask) => {
    if (!maskModes.has(mask.mode) || mask.pt?.a || mask.o?.a || (mask.o?.k ?? 100) < 100)
      throw unsupported('unsupported-script:layout-mask');
    if (mask.x && (mask.x.a || mask.x.k)) throw unsupported('unsupported-script:layout-feather');
    return { mode: mask.mode, inverted: !!mask.inv, points: outline(mask.pt.k) };
  });
}

/** Points of a closed Bezier path; curved edges are split into short straight pieces. */
function outline(shape) {
  const { v = [], i = [], o = [] } = shape;
  if (v.length < 3 || v.length > 128) throw unsupported('unsupported-script:layout-mask-size');
  const points = [];
  for (let k = 0; k < v.length; k++) {
    const next = (k + 1) % v.length;
    const [a, b] = [v[k], v[next]];
    const c1 = [a[0] + (o[k]?.[0] ?? 0), a[1] + (o[k]?.[1] ?? 0)];
    const c2 = [b[0] + (i[next]?.[0] ?? 0), b[1] + (i[next]?.[1] ?? 0)];
    const curved = [o[k], i[next]].some((t) => t && (t[0] || t[1]));
    const steps = curved && v.length <= 16 ? 8 : 1;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const r = 1 - t;
      const w = [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t];
      points.push([0, 1].map((d) => w[0] * a[d] + w[1] * c1[d] + w[2] * c2[d] + w[3] * b[d]));
    }
  }
  if (points.length > 256) throw unsupported('unsupported-script:layout-mask-size');
  return points;
}

/** Layer record: kind, size, source asset, timing window and blend mode. */
export function layerRecord(layer, assets, layout) {
  const kind = layerTypes[layer.ty];
  if (!kind) throw unsupported(`unsupported-script:layout-layer-${layer.ty}`);
  if (layer.tt || layer.td) throw unsupported('unsupported-script:layout-track-matte');
  if (layer.tm) throw unsupported('unsupported-script:layout-time-remap');
  if (layer.parent) throw unsupported('unsupported-script:layout-parent');
  if (layer.ef?.length) throw unsupported('unsupported-script:layout-layer-effects');
  const record = {
    kind,
    name: layer.nm,
    is3d: !!layer.ddd,
    ip: layer.ip,
    op: layer.op,
    start: layer.st ?? 0,
    stretch: layer.sr || 1,
    blend: layer.bm ?? 0,
    masks: masks(layer),
    layer,
  };
  if (kind === 'solid')
    return { ...record, width: layer.sw, height: layer.sh, color: solidColor(layer.sc) };
  const asset = assets.get(layer.refId);
  if (!asset) throw unsupported('unsupported-script:layout-missing-asset');
  if (kind === 'comp') return { ...record, width: layer.w, height: layer.h, comp: asset };
  const file = path.join(layout.folder, asset.u ?? '', asset.p ?? '');
  return { ...record, width: asset.w, height: asset.h, file, exists: fs.existsSync(file) };
}

function solidColor(text) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(text));
  if (!match) throw unsupported('unsupported-script:layout-solid-color');
  return [0, 2, 4].map((at) => parseInt(match[1].slice(at, at + 2), 16) / 255);
}

/** The composition frame inside a nested composition layer at parent frame `f`. */
export function innerFrame(record, f) {
  const local = binary('-', f, float(record.start));
  return record.stretch === 1 ? local : binary('/', local, float(record.stretch));
}

/** True while frame `f` lies in the layer's visible range. */
export function visible(record, f) {
  return binary('&&', binary('>=', f, float(record.ip)), binary('<', f, float(record.op)));
}

/**
 * Video frame index shown at composition frame `f`, clamped to the decoded frames;
 * `rate` is video frames per composition frame.
 */
export function videoFrame(record, f, { count, rate }) {
  const elapsed = binary('*', binary('-', f, float(record.start)), float(rate));
  const index = convert(call('floor', [elapsed]), 'int');
  return call('clamp', [index, int(0), int(count - 1)]);
}
