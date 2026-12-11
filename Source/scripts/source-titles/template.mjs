// Assembles a TitleTemplate (crates/core/src/model/title_template.rs) from a parsed design and
// classifies how completely it can be rendered.
import { layerEffects, layerKeyframes, otherAnimations, textAnimations } from './layer-common.mjs';
import { textContent } from './text-layer.mjs';
import { templateError } from './validate.mjs';
import { clamp, round } from './units.mjs';

const MAX_SLOTS = 16;
const IDENTITY = { x: 0.5, y: 0.5, scaleX: 1, scaleY: 1, rotation: 0 };

function report() {
  return { fatal: new Set(), issues: new Set(), effects: new Map(), animations: new Set() };
}

function common(layer, { design, id, scale = { x: 1, y: 1 } }) {
  const duration = design.duration;
  const start = round(clamp(layer.start, 0, duration), 5);
  const end = round(clamp(layer.end, 0, duration), 5);
  const opacity = clamp(layer.opacity.value, 0, 1);
  return {
    id,
    start,
    end,
    transform: {
      x: round(clamp(layer.x, -10, 10), 6),
      y: round(clamp(layer.y, -10, 10), 6),
      scaleX: round(clamp(scale.x, 0, 100), 6),
      scaleY: round(clamp(scale.y, 0, 100), 6),
      rotation: round(clamp(layer.rotation, -36000, 36000), 4),
      opacity: round(opacity, 4),
    },
    keyframes: layerKeyframes(layer, {
      start,
      end,
      opacity,
      scale: { x: layer.scaleX, y: layer.scaleY },
    }),
  };
}

function noteEffects(layer, state) {
  for (const effect of layer.effects ?? []) state.report.effects.set(effect.id, effect.name);
  for (const issue of layer.issues ?? []) state.report.issues.add(issue);
  if (layer.opacity.blend) state.report.issues.add(`blend mode ${layer.opacity.blend}`);
}

/** Moves a layer by a template-pixel offset given in its own rotated frame. */
function shifted(base, { dx, dy }, design) {
  if (!dx && !dy) return base;
  const angle = (base.transform.rotation * Math.PI) / 180;
  const x = (dx * Math.cos(angle) - dy * Math.sin(angle)) / design.canvas.width;
  const y = (dx * Math.sin(angle) + dy * Math.cos(angle)) / design.canvas.height;
  const move = (value, by) => round(clamp(value + by, -10, 10), 6);
  const keyframes = { ...base.keyframes };
  if (keyframes.x) keyframes.x = keyframes.x.map((key) => ({ ...key, value: move(key.value, x) }));
  if (keyframes.y) keyframes.y = keyframes.y.map((key) => ({ ...key, value: move(key.value, y) }));
  const transform = {
    ...base.transform,
    x: move(base.transform.x, x),
    y: move(base.transform.y, y),
  };
  return { ...base, transform, keyframes };
}

function textLayers(layer, state) {
  const { design } = state;
  const box = {
    width: layer.scaleX * design.canvas.width,
    height: layer.scaleY * design.canvas.height,
  };
  const content = textContent(layer.text, box, state);
  layer.text.issues.forEach((issue) => state.report.issues.add(issue));
  const base = shifted(
    common(layer, { design, id: `layer-${state.next++}` }),
    content.offset,
    design,
  );
  const effects = layerEffects(layer, state.report.issues);
  const text = {
    kind: 'text',
    ...base,
    effects,
    runs: content.runs,
    layout: content.layout,
    ...textAnimations(layer, state.report.animations),
  };
  if (content.runs.length === 1 && state.slots.length < MAX_SLOTS) {
    const slot = {
      id: `text-${state.slots.length + 1}`,
      label: `Text ${state.slots.length + 1}`,
      text: content.runs[0].text,
    };
    state.slots.push(slot);
    text.slot = slot.id;
  }
  const copies = extraCopies(layer, content, text, state);
  if (!content.background) return [...copies, text];
  const background = {
    kind: 'shape',
    ...common(layer, { design, id: `layer-${state.next++}` }),
    ...content.background,
  };
  return [background, ...copies, text];
}

/**
 * Extra text copies behind `text`, sharing its timing, animation and editable slot. The
 * first stored copy sits directly behind the text; later copies go further back.
 */
function extraCopies(layer, content, text, state) {
  const { design } = state;
  return content.extras
    .map((extra) => {
      const offset = {
        dx: content.offset.dx + extra.offset.dx,
        dy: content.offset.dy + extra.offset.dy,
      };
      const base = shifted(common(layer, { design, id: `layer-${state.next++}` }), offset, design);
      return { ...text, ...base, runs: extra.runs };
    })
    .reverse();
}

function mediaLayer(layer, state) {
  const media = state.media.get(layer);
  if (media?.skip) {
    state.report.issues.add(media.issue);
    return [];
  }
  if (!media || media.error) {
    state.report.fatal.add(media?.error ?? 'media unavailable');
    return [];
  }
  media.issues?.forEach((issue) => state.report.issues.add(issue));
  if (layer.media.speedChange) state.report.issues.add('speed change');
  otherAnimations(layer, state.report.animations);
  const scale = { x: layer.scaleX, y: layer.scaleY };
  return [
    {
      kind: 'media',
      ...common(layer, { design: state.design, id: `layer-${state.next++}`, scale }),
      effects: layerEffects(layer, state.report.issues),
      video: media.video,
      ...(media.alpha ? { alpha: media.alpha } : {}),
      width: media.width,
      height: media.height,
      sourceIn: round(clamp(layer.media.sourceIn ?? 0, 0, 86400), 5),
      sourceDuration: round(clamp(media.duration ?? 0, 0, 86400), 5),
    },
  ];
}

function convertLayer(layer, state) {
  // Layers entirely outside the design's length are never visible.
  if (Math.min(layer.end, state.design.duration) <= Math.max(layer.start, 0)) return [];
  noteEffects(layer, state);
  if (layer.kind === 'text') return layer.text ? textLayers(layer, state) : [];
  if (layer.kind === 'media') return mediaLayer(layer, state);
  if (layer.kind === 'effect') {
    for (const effect of layer.effects) state.report.issues.add(`frame effect ${effect.name}`);
    return [];
  }
  state.report.fatal.add(layer.reason ?? 'unsupported layer');
  return [];
}

/** Poster time: once every layer has finished its intro, within the design. */
function posterTime(design, layers) {
  const settled = layers.map((layer) => layer.start + (layer.inAnim?.duration ?? 0));
  const fades = layers.flatMap((layer) =>
    (layer.keyframes.opacity ?? []).slice(0, 2).map((key) => key.time),
  );
  const time = Math.max(0, ...settled, ...fades) + 0.2;
  return round(clamp(time, 0, design.duration * 0.9), 4);
}

function outerIssues(design, state) {
  const outer = design.outer ?? IDENTITY;
  const moved = Object.entries(IDENTITY).some(
    ([key, value]) => Math.abs((outer[key] ?? value) - value) > 1e-3,
  );
  if (moved) state.report.issues.add('group transform');
  for (const effect of outer.effects ?? []) state.report.effects.set(effect.id, effect.name);
}

function support(state, template) {
  const { fatal, issues, effects, animations } = state.report;
  const error = template && templateError(template);
  if (error) fatal.add(`invalid template: ${error}`);
  if (!template?.layers.length) fatal.add('nothing to draw');
  const reasons = [
    ...fatal,
    ...issues,
    ...[...effects.values()].map((name) => `effect ${name}`),
    ...[...animations].map((name) => `animation ${name}`),
  ];
  const status = fatal.size ? 'unsupported' : reasons.length ? 'partial' : 'ready';
  return {
    status,
    reasons: [...new Set(reasons)],
    ignoredEffects: [...effects.keys()].sort(),
    unsupportedAnimations: [...animations].sort(),
  };
}

/**
 * Converts a parsed design. `options.media` maps media layers to {video, alpha?, width,
 * height, duration} or {error}; fonts resolve through `packFonts` then `systemFonts`.
 * Returns {template, support, bundledFonts}; template fonts are filled in by the caller.
 */
export function convertDesign(design, options) {
  const state = { ...options, design, report: report(), slots: [], next: 1, bundled: new Map() };
  state.issues = state.report.issues;
  outerIssues(design, state);
  const ordered = [...design.layers].sort((a, b) => a.track - b.track || a.start - b.start);
  const layers = ordered.flatMap((layer) => convertLayer(layer, state));
  const template = {
    version: 1,
    canvas: {
      width: design.canvas.width,
      height: design.canvas.height,
      fps: round(design.canvas.fps, 4),
    },
    duration: round(clamp(design.duration, 0.01, 600), 5),
    layers,
    slots: state.slots,
    fonts: [],
  };
  if (layers.length) template.posterTime = posterTime(design, layers);
  return {
    template,
    support: support(state, layers.length ? template : undefined),
    bundledFonts: [...state.bundled.values()],
    effectNames: Object.fromEntries(state.report.effects),
  };
}
