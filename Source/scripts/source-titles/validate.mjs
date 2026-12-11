// Mirror of the title template bounds in crates/core/src/model/validation.rs. Templates that
// fail here would be rejected when added to a project, so they are never offered.

const LIMITS = {
  layers: 32,
  runs: 16,
  keyframes: 256,
  text: 2000,
  slots: 16,
  fonts: 32,
  effects: 16,
};
const hex = (value) => /^#[0-9a-fA-F]{6}$/.test(value ?? '');
const within = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const shortId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 64;
const blob = (ref) =>
  /^[0-9a-f]{64}$/.test(ref?.sha256 ?? '') && /^[0-9a-z]{1,8}$/.test(ref?.ext ?? '');

function keyframesError(keys = [], duration) {
  if (keys.length > LIMITS.keyframes) return 'too many keyframes';
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!within(key.time, 0, duration) || !within(key.value, -1e6, 1e6)) return 'invalid keyframes';
    if (i && keys[i - 1].time >= key.time) return 'keyframes out of order';
  }
  return undefined;
}

function commonError(layer, duration) {
  if (
    !within(layer.start, 0, duration) ||
    !within(layer.end, layer.start, duration) ||
    layer.end <= layer.start
  )
    return 'invalid layer time range';
  const t = { x: 0.5, y: 0.5, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, ...layer.transform };
  const placed =
    within(t.x, -10, 10) &&
    within(t.y, -10, 10) &&
    within(t.scaleX, 0, 100) &&
    within(t.scaleY, 0, 100) &&
    within(t.rotation, -36000, 36000) &&
    within(t.opacity, 0, 1);
  if (!placed) return 'invalid layer transform';
  if ((layer.effects ?? []).length > LIMITS.effects) return 'too many effects';
  for (const keys of Object.values(layer.keyframes ?? {})) {
    const error = keyframesError(keys, duration);
    if (error) return error;
  }
  return undefined;
}

function runError(run) {
  const ok =
    shortId(run.fontFamily) &&
    within(run.fontWeight ?? 400, 1, 1000) &&
    within(run.fontSize, 1, 2000) &&
    hex(run.color) &&
    within(run.opacity ?? 1, 0, 1) &&
    within(run.fillOpacity ?? 1, 0, 1) &&
    within(run.blur ?? 0, 0, 500) &&
    (!run.texture ||
      (blob(run.texture.image) &&
        within(run.texture.width, 1, 16384) &&
        within(run.texture.height, 1, 16384))) &&
    (!run.gradient ||
      (run.gradient.stops.length >= 2 && run.gradient.stops.every((s) => hex(s.color)))) &&
    (!run.border ||
      (hex(run.border.color) &&
        within(run.border.width, 0, 500) &&
        within(run.border.blur ?? 0, 0, 500) &&
        (!run.border.gradient || run.border.gradient.stops.every((s) => hex(s.color))))) &&
    (!run.shadow || hex(run.shadow.color)) &&
    (!run.glow || hex(run.glow.color));
  return ok ? undefined : 'invalid text run';
}

function layerError(layer, template) {
  const common = commonError(layer, template.duration);
  if (common) return common;
  if (layer.kind === 'text') {
    const text = layer.runs.reduce((sum, run) => sum + [...run.text].length, 0);
    if (!layer.runs.length || layer.runs.length > LIMITS.runs || text > LIMITS.text)
      return 'invalid text layer';
    if (layer.slot && !(template.slots ?? []).some((slot) => slot.id === layer.slot))
      return 'unknown slot';
    return layer.runs.map(runError).find(Boolean);
  }
  if (layer.kind === 'media')
    return blob(layer.video) && (!layer.alpha || blob(layer.alpha))
      ? undefined
      : 'invalid media layer';
  if (layer.kind === 'shape') return hex(layer.fill) ? undefined : 'invalid shape layer';
  return 'unknown layer kind';
}

/** First validation problem of a template, or undefined when it is valid. */
export function templateError(template) {
  const { canvas, duration } = template;
  if (template.version !== 1) return 'unsupported template version';
  if (
    !within(canvas.width, 16, 7680) ||
    !within(canvas.height, 16, 7680) ||
    !within(canvas.fps, 1, 120)
  )
    return 'invalid canvas';
  if (!within(duration, 0.01, 600)) return 'invalid duration';
  if (template.posterTime !== undefined && !within(template.posterTime, 0, duration))
    return 'invalid poster time';
  if (!template.layers.length || template.layers.length > LIMITS.layers)
    return 'invalid layer count';
  if ((template.slots ?? []).length > LIMITS.slots || (template.fonts ?? []).length > LIMITS.fonts)
    return 'too many slots or fonts';
  if ((template.fonts ?? []).some((font) => !blob(font) || !shortId(font.family)))
    return 'invalid font';
  return template.layers.map((layer) => layerError(layer, template)).find(Boolean);
}
