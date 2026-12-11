// Classifies and converts downloaded clip motions, text animations, music, sound
// effects, elements, backgrounds, voice effects and portrait effects for the
// external content pack. Everything here reads the read-only downloads only;
// writing happens in import-source-motion-media.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { read } from './source-resources.mjs';
import { effectChainCurves } from './source-animation-curves.mjs';

export const motionProperties = [
  'Position_x',
  'Position_y',
  'Scale_x',
  'Scale_y',
  'Rotation',
  'Opacity',
];
const simplifyTolerance = 0.002;

export function resourceInfo(directory) {
  const file = path.join(directory, 'resinfo.json');
  return fs.existsSync(file) ? JSON.parse(read(file)) : {};
}
/**
 * Listing feeds, pricing tiers and internal test labels, which are not content categories.
 * Internal labels are lowercase codes such as `thums_preview_check` or `frank20231031`.
 */
const nonContentCategory =
  /archive|download|trending|test|^all\b|what's new|newly added|^new$|^premium$|^free$|limited free/i;
const internalLabel = /^[a-z0-9_]+$/;
/** Public display metadata only; resource records can contain unrelated private fields. */
export function display(directory, info = resourceInfo(directory)) {
  const names = (info.categories ?? []).map((c) => String(c?.name ?? '').trim());
  const shown = (n) => n && !nonContentCategory.test(n) && !internalLabel.test(n);
  const categories = [...new Set(names.filter(shown))];
  return {
    name: String(info.titles?.en || info.slug || path.basename(directory)).trim(),
    category: categories[0] ?? '',
    categories,
  };
}
export function slug(directory, info = resourceInfo(directory)) {
  const raw = info.slug || path.basename(directory).replace(/^\d+_(\d+_)?/, '');
  return String(raw)
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .slice(0, 120);
}
function dataFiles(directory) {
  const data = path.join(directory, 'Data');
  return fs.existsSync(data) ? fs.readdirSync(data).map((name) => path.join(data, name)) : [];
}
function json(file) {
  return JSON.parse(read(file));
}
/** UTF-8 or UTF-16LE (with byte order mark) text without the mark. */
function textFile(file) {
  const bytes = fs.readFileSync(file);
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  return bytes.toString(utf16 ? 'utf16le' : 'utf8').replace(/^﻿/, '');
}

// ---------- Motions ----------

/** Douglas-Peucker on [time, value] points; keeps ends, stays within `tolerance`. */
export function simplify(points, tolerance) {
  if (points.length <= 2) return points;
  const [a, b] = [points[0], points.at(-1)];
  let worst = -1;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [t, v] = points[i];
    const f = (t - a[0]) / Math.max(1e-12, b[0] - a[0]);
    const error = Math.abs(v - (a[1] + (b[1] - a[1]) * f));
    if (error > worst) [worst, index] = [error, i];
  }
  if (worst <= tolerance) return [a, b];
  return [
    ...simplify(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplify(points.slice(index), tolerance),
  ];
}
function linearKeys(points) {
  const values = points.map((p) => p[1]);
  const tolerance = Math.max((Math.max(...values) - Math.min(...values)) * simplifyTolerance, 1e-6);
  return simplify(points, tolerance).map(([time, value]) => ({ time, value, interpolation: 1 }));
}
function cubic(a, b, c, d, s) {
  const r = 1 - s;
  return r * r * r * a + 3 * r * r * s * b + 3 * r * s * s * c + s * s * s * d;
}
function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

/**
 * Converts the older XML motion format: per-key scale/alpha/rotation and a spatial
 * Bezier path whose anchors (every third point) are reached at each key time.
 */
export function legacyMotionCurves(xml) {
  const effects = [...xml.matchAll(/<MotionEffect\b([^>]*)\/>/g)].map((m) => attributes(m[1]));
  const path = [...xml.matchAll(/<Point\b([^>]*)\/>/g)].map((m) => attributes(m[1]));
  if (effects.length < 2) throw Error('The motion has fewer than two keyframes.');
  // Anchors sit at every third point; the final anchor may omit its unused leaving handle.
  if (![effects.length * 3 - 1, effects.length * 3 - 2].includes(path.length))
    throw Error(`The motion path has ${path.length} points for ${effects.length} keyframes.`);
  const times = effects.map((e) => Number(e.KeyFrame));
  if (times.some((t, i) => !Number.isFinite(t) || (i && t < times[i - 1])))
    throw Error('The motion keyframes are not in order.');
  const series = (read) => linearKeys(effects.map((e, i) => [times[i], read(e)]));
  const curves = {
    Scale_x: series((e) => Number(e.scaleX) * 100),
    Scale_y: series((e) => Number(e.scaleY) * 100),
    Rotation: series((e) => Number(e.rotate)),
    Opacity: series((e) => Number(e.alpha)),
  };
  const position = { x: [], y: [] };
  const point = (i) => [Number(path[i].XPos), Number(path[i].YPos)];
  for (let k = 0; k < effects.length - 1; k++) {
    const [p0, p1, p2, p3] = [point(3 * k), point(3 * k + 1), point(3 * k + 2), point(3 * k + 3)];
    const steps = 16;
    for (let s = k ? 1 : 0; s <= steps; s++) {
      const u = s / steps;
      const time = times[k] + (times[k + 1] - times[k]) * u;
      position.x.push([time, cubic(p0[0], p1[0], p2[0], p3[0], u)]);
      position.y.push([time, cubic(p0[1], p1[1], p2[1], p3[1], u)]);
    }
  }
  curves.Position_x = linearKeys(position.x);
  curves.Position_y = linearKeys(position.y);
  for (const [name, keys] of Object.entries(curves))
    if (keys.some((k) => !Number.isFinite(k.value))) throw Error(`The ${name} curve is invalid.`);
  return curves;
}

function sceneOf(info, fallbackName) {
  const sub = Number(info.element_sub_type);
  if ([2801, 2701].includes(sub)) return 'animation_scene_in';
  if ([2802, 2702].includes(sub)) return 'animation_scene_out';
  // Clip combos span the whole clip.
  if (sub === 2803) return 'animation_scene_combo';
  return /(^|_)out(_|$)/i.test(fallbackName) ? 'animation_scene_out' : 'animation_scene_in';
}
function transformCurves(curves) {
  const unsupported = Object.keys(curves).filter((name) => !motionProperties.includes(name));
  if (unsupported.length) throw Error(`The motion animates ${unsupported.join(', ')}.`);
  if (!Object.keys(curves).length) throw Error('The motion has no transform keyframes.');
  return curves;
}
function lastTime(curves) {
  return Math.max(...Object.values(curves).flatMap((keys) => keys.map((k) => k.time)), 0);
}
/** A motions-manifest entry; curves keep the source keyframe shape. */
function motionEntry(directory, { prefix, titles, curves, duration }) {
  const info = resourceInfo(directory);
  const { name, category } = display(directory, info);
  return {
    id: `motion:${prefix}:${slug(directory, info)}`,
    name,
    scene: sceneOf(info, path.basename(directory)),
    category,
    titles,
    duration,
    animation: null,
    curves,
    source: { pack: path.basename(directory) },
  };
}

/** Clip motion pack: an effect-chain motion, an older XML motion, or a shader (another importer). */
export function clipMotion(directory) {
  const files = dataFiles(directory);
  const data = files.find((f) => path.basename(f).toLowerCase() === 'data.json');
  if (files.some((f) => path.basename(f).toLowerCase() === 'filter.xml'))
    return { status: 'deferred', kind: 'shader', reason: 'Rendered by a shader effect program.' };
  if (data) {
    const source = json(data);
    const curves = transformCurves(effectChainCurves(source));
    const outPoint = Number(source.outPoint) / 1e7;
    const duration = outPoint > 0 ? Math.max(outPoint, lastTime(curves)) : lastTime(curves);
    return {
      status: 'motion',
      entry: motionEntry(directory, { prefix: 'clip', titles: false, curves, duration }),
    };
  }
  const xml = files.find((f) => f.toLowerCase().endsWith('.xml'));
  if (!xml) throw Error('The motion has no keyframe data.');
  const curves = legacyMotionCurves(textFile(xml));
  return {
    status: 'motion',
    kind: 'path',
    entry: motionEntry(directory, { prefix: 'clip', titles: false, curves, duration: 1 }),
  };
}

export const textAnimationReasons = {
  2: 'Uses a built-in text animation program that is not available.',
  3: 'Animates individual characters, which titles do not support yet.',
  4: 'Uses a built-in text animation program that is not available.',
  5: 'Animates text with a motion graphics template that is not available yet.',
  effect: 'Uses a text effect program that is not available.',
};

/** Some preset downloads keep their swatch in the widescreen variant folder. */
export function textPreviewFile(directory) {
  const files = fs.readdirSync(directory);
  for (const name of ['previewvideo.mp4', 'preview.mp4']) {
    const match = files.find((file) => file.toLowerCase() === name);
    if (match) return match;
  }
  const wide = path.join(directory, '16_9');
  if (!fs.existsSync(wide)) return;
  const movies = fs.readdirSync(wide).filter((name) => /\.mp4$/i.test(name));
  if (movies.length === 1) return path.join('16_9', movies[0]);
}
/** Text animation pack: transform motion, motion-graphics id (for titles) or unavailable. */
export function textAnimation(directory) {
  const files = dataFiles(directory).filter((f) => f.toLowerCase().endsWith('.json'));
  if (!files.length) throw Error('The text animation has no data.');
  const source = json(files.find((f) => /data\.json$/i.test(f)) ?? files[0]);
  const effects = source.effectChain?.effectList ?? [];
  const unavailable = (reason, extra = {}) => ({
    status: 'unavailable',
    ...extra,
    entry: {
      ...motionEntry(directory, { prefix: 'text', titles: true, curves: {}, duration: 0 }),
      unavailable: reason,
    },
  });
  if (effects.some((e) => e.id === 'video/effect/motion')) {
    const curves = transformCurves(effectChainCurves(source));
    return {
      status: 'motion',
      entry: motionEntry(directory, {
        prefix: 'text',
        titles: true,
        curves,
        duration: lastTime(curves),
      }),
    };
  }
  if (effects.length) return unavailable(textAnimationReasons.effect, { effectId: effects[0].id });
  const type = Number(source.animation?.type);
  if (type === 5)
    return unavailable(textAnimationReasons[5], { motionGraphics: source.animation.stringParam });
  if (textAnimationReasons[type]) return unavailable(textAnimationReasons[type]);
  throw Error('The text animation type is not recognized.');
}

// ---------- Library media ----------

/** Audio container from the file's first bytes, for downloads stored without an audio extension. */
export function sniffAudioExtension(file) {
  const handle = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(12);
    fs.readSync(handle, head, 0, head.length, 0);
    const text = (start, end) => head.toString('latin1', start, end);
    if (text(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return 'mp3';
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'wav';
    if (text(0, 4) === 'OggS') return 'ogg';
    if (text(4, 8) === 'ftyp') return 'm4a';
    return undefined;
  } finally {
    fs.closeSync(handle);
  }
}
/** The item's single audio file and its real extension; sound downloads may use `.cof`. */
export function audioFile(directory, preferred) {
  const audio = dataFiles(directory).filter((f) => /\.(mp3|wav|m4a|ogg|cof)$/i.test(f));
  const file =
    audio.find((f) => path.basename(f).toLowerCase() === preferred) ??
    (audio.length === 1 ? audio[0] : undefined);
  const ext = file && sniffAudioExtension(file);
  return ext ? { file, ext } : undefined;
}
/** Downloaded audio sub-types: 601 is music and 602 is a sound effect. */
export function audioRole(directory, info = resourceInfo(directory)) {
  return { 601: 'music', 602: 'sound-effect' }[info.element_sub_type];
}
export function mediaFile(directory) {
  const files = dataFiles(directory).filter((f) => /\.(webm|mp4|mov|png|jpe?g)$/i.test(f));
  return files.length === 1 ? files[0] : files.find((f) => f.toLowerCase().endsWith('.webm'));
}
const alphaMode = Buffer.from([0x53, 0xc0, 0x81, 0x01]);
/** Mirrors crates/core/src/media/webm.rs: WebM AlphaMode set in the header. */
export function webmHasAlpha(file) {
  if (!file.toLowerCase().endsWith('.webm')) return false;
  const handle = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(64 * 1024);
    const length = fs.readSync(handle, header, 0, header.length, 0);
    return header.subarray(0, length).includes(alphaMode);
  } finally {
    fs.closeSync(handle);
  }
}
/** Library entry without file references; the importer adds `file` and `cover`. */
export function libraryItem(directory, role) {
  const info = resourceInfo(directory);
  const { name, category, categories } = display(directory, info);
  const prefix = {
    music: 'audio:music',
    'sound-effect': 'audio:sfx',
    element: 'media:element',
    background: 'media:background',
  }[role];
  return { id: `${prefix}:${slug(directory, info)}`, role, name, category, categories };
}

// ---------- Voice effects ----------

/** Downloaded voice effect id -> built-in preset, with how parameters convert. */
export const voiceEffectMap = {
  Big_Room: {
    voiceFilter: 'large-room',
    note: 'Reverb type 1 at level 5 is the large-room preset.',
  },
  Echo: {
    voiceFilter: 'echo',
    note: 'Echo delay 350 ms and gain 0.5 map to aecho delay 350 and decay 0.5.',
  },
  Lobby: { voiceFilter: 'lobby', note: 'Reverb type 2 at level 5 is the lobby preset.' },
  Phone: {
    voiceFilter: 'telephone',
    note: 'Phone band-limit maps to the 300-3400 Hz telephone preset.',
  },
  Small_Room: {
    voiceFilter: 'small-room',
    note: 'Reverb type 0 at level 5 is the small-room preset.',
  },
  voice_change_audio_corridor: {
    voiceFilter: 'corridor',
    note: 'Default level 10 is the corridor preset.',
  },
  voice_change_cave: {
    voiceFilter: 'cave',
    note: 'Default reverb 10 and drop 7 are the cave preset.',
  },
  voice_change_child: { voiceCharacter: 'child', note: 'Fixed type; +5 semitones.' },
  voice_change_church: { voiceFilter: 'church', note: 'No parameters.' },
  voice_change_deep: { voiceCharacter: 'deep', note: 'Default level 5 is a -5 semitone shift.' },
  voice_change_desert: { voiceFilter: 'desert', note: 'Fixed type.' },
  voice_change_echo: {
    voiceFilter: 'echo',
    note: 'Single-mode surround echo maps to the echo preset.',
  },
  voice_change_electrical: {
    voiceFilter: 'electrical',
    note: 'Default level 7 is the electrical preset.',
  },
  voice_change_evil: {
    voiceCharacter: 'evil',
    note: 'Default level 7 is the evil preset (-7 semitones with echo).',
  },
  voice_change_forest: { voiceFilter: 'forest', note: 'Fixed type.' },
  voice_change_glacier: { voiceFilter: 'glacier', note: 'Fixed type.' },
  voice_change_haas: { voiceFilter: 'haas', note: 'Fixed mode; 18 ms inter-channel delay.' },
  voice_change_helium: {
    voiceCharacter: 'helium',
    note: 'Level 0 default is the +10 semitone helium preset.',
  },
  voice_change_man: { voiceCharacter: 'man', note: 'Fixed type; -3 semitones.' },
  voice_change_megaphone: {
    voiceFilter: 'megaphone',
    note: 'Default strength 10 is the megaphone preset.',
  },
  voice_change_phonograph: {
    voiceFilter: 'phonograph',
    note: 'Default strength 10 is the phonograph preset.',
  },
  voice_change_radio: { voiceFilter: 'radio', note: 'Fixed type.' },
  voice_change_rain: { voiceFilter: 'rain', note: 'Fixed type.' },
  voice_change_roadside: { voiceFilter: 'roadside', note: 'Fixed type.' },
  voice_change_robot: { voiceCharacter: 'robot', note: 'Fixed type.' },
  voice_change_robot2: { voiceCharacter: 'robot-2', note: 'Fixed type.' },
  voice_change_rotating: { voiceFilter: 'rotating', note: 'Default level 5 is a 0.5 Hz rotation.' },
  voice_change_trembling: {
    voiceFilter: 'trembling',
    note: 'Default frequency 7 and amplitude 9 are the trembling preset.',
  },
  voice_change_vinyl: {
    voiceFilter: 'vinyl',
    note: 'Default strength 10 is the vinyl preset; the noise layer (7) is not added.',
  },
  voice_change_walkie_talkie: {
    voiceFilter: 'walkie-talkie',
    note: 'Default level 10 is the walkie-talkie preset.',
  },
  voice_change_water: { voiceCharacter: 'water', note: 'Fixed type.' },
  voice_change_wind: { voiceFilter: 'wind', note: 'Fixed type.' },
  voice_change_woman: { voiceCharacter: 'woman', note: 'Fixed type; +3 semitones.' },
};
export const voiceEffectUnavailable = {
  voice_change_circular:
    'Circular panning with position and speed controls has no equivalent built-in voice preset.',
};
function voiceParameters(directory) {
  const description = dataFiles(directory).find((f) => /description\.json$/i.test(f));
  if (description)
    return Object.fromEntries(
      (json(description).params ?? []).map((p) => [p.name, p.default_value]),
    );
  const data = dataFiles(directory).find((f) => /data\.xml$/i.test(f));
  const xml = data ? read(data) : '';
  return Object.fromEntries(
    [...xml.matchAll(/key="Effect\.(\w+)" type="\w+" value="([^"]*)"/g)].map((m) => [
      m[1],
      Number(m[2]),
    ]),
  );
}
/** Maps one downloaded voice effect onto a built-in preset or explains why it cannot. */
export function voiceEffect(directory) {
  const key = path.basename(directory).replace(/^\d+_/, '');
  const parameters = voiceParameters(directory);
  const mapped = voiceEffectMap[key];
  if (mapped) return { pack: path.basename(directory), status: 'mapped', parameters, ...mapped };
  return {
    pack: path.basename(directory),
    status: 'unavailable',
    parameters,
    reason: voiceEffectUnavailable[key] ?? 'No equivalent built-in voice preset.',
  };
}

// ---------- Portrait effects ----------

/** Portrait effects that use the native segmentation module rather than a shader. */
export function humanSegment(directory) {
  const filter = dataFiles(directory).find((f) => /filter\.xml$/i.test(f));
  const xml = filter ? read(filter) : '';
  if (!/<HumanSegment/i.test(xml)) return undefined;
  return {
    pack: path.basename(directory),
    name: display(directory).name,
    program: xml.match(/<Name>([^<]+)<\/Name>/)?.[1] ?? '',
    owner: 'shader-effects importer',
    reason:
      'Needs the clone/afterimage/border compositing stages around segmentation, not only the mask.',
  };
}
