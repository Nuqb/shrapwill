// Converts a downloaded split-screen layout (`data.xml` plus its Lottie schema) into
// frame-anchored cell masks. Only shape geometry is evaluated: layer and group
// transforms with eased keyframes, animated paths, fills, strokes and trim paths.
// Cells come from `Mask_NN` layers and divider lines from `Stroke_NN` layers.
// Spatial (curved) position paths are followed linearly between keyframes.

const BEZIER_STEPS = 12;
const TOLERANCE = 4e-4;

// ---- data.xml ----
const property = (xml, key) =>
  xml.match(new RegExp(`<Property[^>]*key="${key.replace('.', '\\.')}"[^>]*>`))?.[0];
const valueOf = (tag) => tag?.match(/value="([^"]*)"/)?.[1];

/** Reads the layout's frame rate, length, cell count, schema and overlay file names. */
export function parseLayoutXml(xml) {
  const rate = valueOf(property(xml, 'Render.Framerate'))?.match(/\[(\d+),\s*(\d+)\]/);
  const range = valueOf(property(xml, 'Render.RangeFrameNumber'))?.match(
    /Start:(\d+),\s*End:(\d+)/,
  );
  const fps = rate ? Number(rate[1]) / Number(rate[2]) : 25;
  const frames = range ? Number(range[2]) - Number(range[1]) + 1 : Math.round(fps * 5);
  const schema = valueOf(property(xml, 'Schema.File'))?.replace('%TemplatePath%/', '');
  const overlays = [...xml.matchAll(/value="%TemplatePath%\/([^"]+\.(?:webm|mov|mp4))"/gi)].map(
    (m) => m[1],
  );
  return { fps, frames, duration: frames / fps, schema, overlay: overlays[0] };
}

// ---- Keyframed values ----
function bezierProgress(out, inn, x) {
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const [x1, y1, x2, y2] = [first(out.x), first(out.y), first(inn.x), first(inn.y)];
  const curve = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0,
    high = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (curve(x1, x2, mid) < x) low = mid;
    else high = mid;
  }
  return curve(y1, y2, (low + high) / 2);
}
const lerp = (a, b, t) =>
  Array.isArray(a)
    ? a.map((v, i) => lerp(v, b[i], t))
    : a && typeof a === 'object'
      ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, lerp(v, b[k], t)]))
      : typeof a === 'number'
        ? a + (b - a) * t
        : a;

/** A Lottie property at local frame `t`. Shape keyframes wrap their value in an array. */
export function valueAt(prop, t) {
  if (!prop) return undefined;
  if (prop.s && prop.x !== undefined) return [valueAt(prop.x, t), valueAt(prop.y, t)];
  if (!prop.a) return prop.k;
  const keys = prop.k;
  const unwrap = (v) => (Array.isArray(v) && v.length === 1 && typeof v[0] === 'object' ? v[0] : v);
  if (t <= keys[0].t) return unwrap(keys[0].s);
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i],
      next = keys[i + 1];
    if (t >= next.t) continue;
    const end = key.e ?? next.s;
    if (key.h || end === undefined) return unwrap(key.s);
    const span = next.t - key.t;
    const eased =
      key.o && key.i ? bezierProgress(key.o, key.i, (t - key.t) / span) : (t - key.t) / span;
    return unwrap(lerp(key.s, end, eased));
  }
  const last = keys[keys.length - 1];
  return unwrap(last.s ?? keys[keys.length - 2]?.e);
}

// ---- Geometry ----
const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** position · rotation · scale · −anchor, as After Effects composes a transform. */
function transformMatrix(ks, t) {
  const [px, py] = valueAt(ks.p, t) ?? [0, 0];
  const [ax, ay] = valueAt(ks.a, t) ?? [0, 0];
  const [sx, sy] = (valueAt(ks.s, t) ?? [100, 100]).map((v) => v / 100);
  const r = ((valueAt(ks.r, t) ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return multiply([c * sx, s * sx, -s * sy, c * sy, px, py], [1, 0, 0, 1, -ax, -ay]);
}
const opacityOf = (ks, t) => (ks?.o === undefined ? 1 : (valueAt(ks.o, t) ?? 100) / 100);

function flatten(shape) {
  const { v, i, o, c } = shape;
  if (!v?.length) return [];
  const points = [v[0]];
  const count = c ? v.length : v.length - 1;
  for (let j = 0; j < count; j++) {
    const a = v[j],
      b = v[(j + 1) % v.length];
    const c1 = [a[0] + o[j][0], a[1] + o[j][1]];
    const c2 = [b[0] + i[(j + 1) % v.length][0], b[1] + i[(j + 1) % v.length][1]];
    const curved = o[j].some(Boolean) || i[(j + 1) % v.length].some(Boolean);
    for (let k = 1; k <= (curved ? BEZIER_STEPS : 1); k++) {
      const t = k / (curved ? BEZIER_STEPS : 1),
        u = 1 - t;
      points.push(
        [0, 1].map(
          (d) => u ** 3 * a[d] + 3 * u * u * t * c1[d] + 3 * u * t * t * c2[d] + t ** 3 * b[d],
        ),
      );
    }
  }
  if (c) points.pop();
  return points;
}

function trim(points, closed, [start, end]) {
  if (end - start >= 1 - 1e-9) return points;
  const line = closed ? [...points, points[0]] : points;
  const lengths = [0];
  for (let j = 1; j < line.length; j++)
    lengths.push(
      lengths[j - 1] + Math.hypot(line[j][0] - line[j - 1][0], line[j][1] - line[j - 1][1]),
    );
  const total = lengths[lengths.length - 1];
  const at = (distance) => {
    const j = Math.max(
      1,
      lengths.findIndex((l) => l >= distance),
    );
    const span = lengths[j] - lengths[j - 1] || 1;
    return lerp(line[j - 1], line[j], (distance - lengths[j - 1]) / span);
  };
  const piece = (from, to) => {
    if (to - from <= 1e-9) return [];
    const inner = line.filter((_, j) => lengths[j] > from * total && lengths[j] < to * total);
    return [at(from * total), ...inner, at(to * total)];
  };
  return start >= 0 && end <= 1
    ? piece(start, end)
    : [...piece((start + 1) % 1, 1), ...piece(0, end % 1)];
}
function trimRange(tm, t) {
  const offset = (valueAt(tm.o, t) ?? 0) / 360;
  let [s, e] = [(valueAt(tm.s, t) ?? 0) / 100, (valueAt(tm.e, t) ?? 100) / 100];
  if (s > e) [s, e] = [e, s];
  const shift = offset - Math.floor(offset);
  return [s + shift, e + shift];
}

const signedArea = (poly) =>
  poly.reduce((sum, [x, y], j) => {
    const [nx, ny] = poly[(j + 1) % poly.length];
    return sum + x * ny - nx * y;
  }, 0);
/** Consistent winding so nonzero filling unions overlapping polygons. */
const oriented = (poly) => (signedArea(poly) < 0 ? [...poly].reverse() : poly);

// One outline polygon per stroked line: the left offsets forward, then the right
// offsets back, with mitered joins (limited at sharp corners).
function strokePolygons(line, width) {
  const half = width / 2;
  const points = line.filter(
    (p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6,
  );
  if (points.length < 2) return [];
  const normals = points.slice(1).map(([bx, by], j) => {
    const [ax, ay] = points[j];
    const length = Math.hypot(bx - ax, by - ay);
    return [-(by - ay) / length, (bx - ax) / length];
  });
  const offsets = points.map((_, i) => {
    const [a, b] = [normals[i - 1], normals[i]];
    if (!a || !b) return (a ?? b).map((v) => v * half);
    const [mx, my] = [a[0] + b[0], a[1] + b[1]];
    const length = Math.hypot(mx, my);
    if (length < 1e-6) return b.map((v) => v * half);
    const cos = (mx / length) * a[0] + (my / length) * a[1];
    const miter = half / Math.max(cos, 0.25);
    return [(mx / length) * miter, (my / length) * miter];
  });
  const left = points.map(([x, y], i) => [x + offsets[i][0], y + offsets[i][1]]);
  const right = points.map(([x, y], i) => [x - offsets[i][0], y - offsets[i][1]]);
  return [oriented([...left, ...right.reverse()])];
}

/** Filled and stroked polygons (composition pixels) of a group's items at frame `t`. */
function groupShapes(items, matrix, t, inherited) {
  const tr = items.find((item) => item.ty === 'tr');
  const local = tr ? multiply(matrix, transformMatrix(tr, t)) : matrix;
  const opacity = inherited * opacityOf(tr, t);
  const tm = items.find((item) => item.ty === 'tm');
  const fill = items.find((item) => item.ty === 'fl');
  const stroke = items.find((item) => item.ty === 'st');
  const out = { fills: [], strokes: [], opacity: fill ? opacity * opacityOf(fill, t) : opacity };
  const scale = Math.sqrt(Math.abs(local[0] * local[3] - local[1] * local[2]));
  for (const item of items) {
    if (item.ty === 'gr') {
      const inner = groupShapes(item.it, local, t, opacity);
      out.fills.push(...inner.fills);
      out.strokes.push(...inner.strokes);
      if (inner.fills.length) out.opacity = inner.opacity;
      continue;
    }
    if (item.ty !== 'sh' || item.hd) continue;
    const shape = valueAt(item.ks, t);
    const points = flatten(shape).map((p) => apply(local, p));
    if (fill && shape.c && points.length >= 3) out.fills.push(oriented(points));
    if (stroke) {
      const width = (valueAt(stroke.w, t) ?? 0) * scale;
      const range = tm ? trimRange(tm, t) : [0, 1];
      if (width > 0) out.strokes.push(...strokePolygons(trim(points, shape.c, range), width));
    }
  }
  return out;
}

function layerWorld(layer, byIndex, t) {
  let matrix = transformMatrix(layer.ks, t - (layer.st ?? 0));
  for (let parent = byIndex.get(layer.parent); parent; parent = byIndex.get(parent.parent))
    matrix = multiply(transformMatrix(parent.ks, t - (parent.st ?? 0)), matrix);
  return matrix;
}

function layerShapes(layer, byIndex, frame) {
  const visible = frame >= (layer.ip ?? 0) && frame < (layer.op ?? Infinity);
  if (!visible) return { fills: [], strokes: [], opacity: 0 };
  const t = frame - (layer.st ?? 0);
  const shapes = groupShapes(layer.shapes ?? [], layerWorld(layer, byIndex, frame), t, 1);
  return { ...shapes, opacity: shapes.opacity * opacityOf(layer.ks, t) };
}

// ---- Keys ----
const round = (v) => Math.round(v * 1e5) / 1e5;
const normalized = (polys, w, h) =>
  polys.map((poly) => poly.map(([x, y]) => [round(x / w), round(y / h)]));
const sameStructure = (a, b) =>
  a.paths.length === b.paths.length && a.paths.every((p, i) => p.length === b.paths[i].length);
function close(a, b, key) {
  if (!sameStructure(a, b) || !sameStructure(a, key)) return false;
  const t = (key.at - a.at) / (b.at - a.at);
  if (Math.abs(a.opacity + (b.opacity - a.opacity) * t - key.opacity) > 0.01) return false;
  return key.paths.every((path, i) =>
    path.every((p, j) =>
      [0, 1].every(
        (d) =>
          Math.abs(a.paths[i][j][d] + (b.paths[i][j][d] - a.paths[i][j][d]) * t - p[d]) <=
          TOLERANCE,
      ),
    ),
  );
}
/** Drops keys that linear interpolation between their neighbors reproduces. */
export function simplifyKeys(keys) {
  if (keys.length <= 2) return keys;
  const kept = [keys[0]];
  let anchor = 0;
  for (let end = 2; end <= keys.length; end++) {
    const candidate = keys[Math.min(end, keys.length - 1)];
    const fits =
      end < keys.length &&
      keys.slice(anchor + 1, end).every((key) => close(keys[anchor], candidate, key));
    if (!fits) {
      kept.push(keys[end - 1]);
      anchor = end - 1;
    }
  }
  if (
    kept.length === 2 &&
    JSON.stringify(kept[0].paths) === JSON.stringify(kept[1].paths) &&
    kept[0].opacity === kept[1].opacity
  )
    return [kept[0]];
  return kept;
}

/**
 * Evaluates the layout's cells and dividers over its length.
 * Returns `{ width, height, cells: [{ index, keys }], strokes: keys | null }`,
 * with keys `{ at, opacity, paths }` in frame-normalized coordinates.
 */
export function layoutMasks(lottie, { fps, frames }) {
  const { w, h } = lottie;
  const byIndex = new Map(lottie.layers.map((l) => [l.ind, l]));
  const static_ = (lottie.op ?? 1) - (lottie.ip ?? 0) <= 1;
  const sampleCount = static_ ? 1 : Math.min(frames, Math.ceil(lottie.op - (lottie.ip ?? 0)));
  const layerRate = lottie.fr || fps;
  const cells = lottie.layers
    .filter((l) => /^Mask_\d+$/i.test(l.nm))
    .map((l) => ({ layer: l, index: Number(l.nm.match(/\d+/)[0]) }))
    .sort((a, b) => a.index - b.index);
  const strokes = lottie.layers.filter((l) => /^Stroke_\d+$/i.test(l.nm));
  const keysFor = (evaluate) =>
    simplifyKeys(
      Array.from({ length: sampleCount }, (_, frame) => {
        const { paths, opacity } = evaluate(frame + (lottie.ip ?? 0));
        return {
          at: round(frame / layerRate),
          opacity: round(paths.length ? opacity : 0),
          paths: normalized(paths, w, h),
        };
      }),
    );
  return {
    width: w,
    height: h,
    cells: cells.map(({ layer, index }) => ({
      index,
      keys: keysFor((frame) => {
        const shapes = layerShapes(layer, byIndex, frame);
        return { paths: shapes.fills, opacity: shapes.opacity };
      }),
    })),
    strokes: strokes.length
      ? keysFor((frame) => {
          const all = strokes.map((layer) => layerShapes(layer, byIndex, frame));
          return {
            paths: all.flatMap((s) => s.strokes),
            opacity: Math.max(0, ...all.filter((s) => s.strokes.length).map((s) => s.opacity)),
          };
        })
      : null,
  };
}
