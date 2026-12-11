import spatialMotion from './spatial-motion.json' with { type: 'json' };
import letterbox from './letterbox.json' with { type: 'json' };
import manifest from './manifest.json' with { type: 'json' };
import effects from './effects-manifest.json' with { type: 'json' };
import { effectCapabilities } from './effectCapabilities.ts';
import motionPatches from './motion-patches.json' with { type: 'json' };
import features from './runtime-features.json' with { type: 'json' };
import type { CurveSegment } from './AnimationCurves';

/** A compiled-in asset name or a content-pack blob reference. */
export type TextureFile = string | { sha256: string; ext: string };
export type OriginalProgram = {
  kind: string;
  name: string;
  status: string;
  body: string;
  preamble: string;
  knobs?: {
    name: string;
    min: number;
    max: number;
    step: number;
    value: number;
    toggle?: boolean;
    unit?: string;
    enabledBy?: number;
  }[];
  editableTextures?: OriginalProgram['textures'];
  editablePasses?: RenderStage[];
  controlLimits?: Record<string, [number, number, number]>;
  controls?: string[];
  defaults?: Record<string, unknown>;
  sceneInputs?: number;
  textures?: {
    files: TextureFile[];
    browserFrames?: TextureFile[];
    format?: string;
    timing?: string;
    width?: number;
    height?: number;
    fps?: number;
    frameCount?: number;
    frame?: number;
    span?: number;
    loop?: boolean;
    expression?: unknown;
  }[];
  passes?: RenderStage[];
  analysis?: string;
  /** Runtime features the recipe needs; see `runtime-features.json`. */
  requires?: string[];
  switchInput?: boolean;
  curves?: CurveSegment[][];
};
export type RenderStage = {
  body: string;
  inputs: number[];
  scale?: number;
  size?: number[];
  format?: string;
  largeScale?: number;
};

function adaptMotion<T extends OriginalProgram>(entry: T): T {
  const patch = motionPatches.find((p) => entry.body.includes(p.match));
  if (!patch) return entry;
  const adapt = (body: string) =>
    patch.replacements.reduce((code, [before, after]) => code.replaceAll(before, after), body);
  return {
    ...entry,
    body: adapt(entry.body),
    passes: entry.passes?.map((p) => ({ ...p, body: adapt(p.body) })),
  };
}

export const supportsElementMotion = (recipe?: OriginalProgram) =>
  effectCapabilities(recipe).spatial;

export const portedShaders = manifest.filter(
  (entry) => entry.status === 'shader' && !entry.utility && !entry.aliasOf,
);
const compiledPrograms = [...manifest, ...effects, spatialMotion, letterbox];
const programs = new Map<string, OriginalProgram>(
  compiledPrograms
    .filter((entry) => ['shader', 'requires-host-random-semantics'].includes(entry.status))
    .map((entry) => [entry.kind, adaptMotion(entry)]),
);
const compiledKinds = new Set(compiledPrograms.map((entry) => entry.kind));

/** A recipe listed by the installed content pack. */
export type PackProgram = OriginalProgram & {
  sourceType?: string;
  family: string;
  category: string;
  /** Where the entry was imported from: `Download/<folder>/<group>/<name>`. */
  pack?: string;
  cover?: { sha256: string; ext: string };
};
let packPrograms = new Map<string, PackProgram>();
let unsupportedPackKinds = new Set<string>();
let packList: readonly PackProgram[] = [];
const packListeners = new Set<() => void>();
const packKindPattern = /^[a-z0-9_]{1,64}$/;
const runtimeFeatures = new Set<string>(features);

/** True when every runtime feature a recipe lists is implemented by both renderers. */
export function runnableRequirements(requires: unknown) {
  return (
    requires === undefined ||
    (Array.isArray(requires) &&
      requires.every((feature) => typeof feature === 'string' && runtimeFeatures.has(feature)))
  );
}

/** The preset's category, unless it only repeats the folder its resources came from. */
function packCategory({ category, pack }: Partial<PackProgram>) {
  const folder = typeof pack === 'string' ? pack.split('/')[1] : undefined;
  return typeof category === 'string' && category && category !== folder ? category : 'Other';
}
function packProgram(entry: unknown): PackProgram | undefined {
  const value = entry as Partial<PackProgram> | null;
  if (
    !value ||
    typeof value.kind !== 'string' ||
    !packKindPattern.test(value.kind) ||
    compiledKinds.has(value.kind) ||
    value.status !== 'shader' ||
    !runnableRequirements(value.requires) ||
    typeof value.body !== 'string' ||
    (value.textures !== undefined && !Array.isArray(value.textures))
  )
    return undefined;
  return adaptMotion({
    ...(value as PackProgram),
    textures: Array.isArray(value.editableTextures) ? value.editableTextures : value.textures,
    passes: Array.isArray(value.editablePasses) ? value.editablePasses : value.passes,
    name: typeof value.name === 'string' ? value.name : value.kind,
    preamble: typeof value.preamble === 'string' ? value.preamble : '',
    family: typeof value.family === 'string' ? value.family : '',
    category: packCategory(value),
  });
}
/**
 * Replaces the content-pack recipes (entries of the effects, overlays and transitions
 * manifests). Compiled-in kinds keep precedence; malformed entries are skipped.
 */
export function installPackPrograms(entries: readonly unknown[]) {
  const next = new Map<string, PackProgram>();
  const unsupported = new Set<string>();
  for (const entry of entries) {
    const program = packProgram(entry);
    if (program && !next.has(program.kind)) next.set(program.kind, program);
    const value = entry as Partial<PackProgram> | null;
    if (!program && typeof value?.kind === 'string' && !runnableRequirements(value.requires))
      unsupported.add(value.kind);
  }
  packPrograms = next;
  unsupportedPackKinds = unsupported;
  packList = [...next.values()];
  packListeners.forEach((listener) => listener());
}
/** An installed pack recipe left out because it needs a rendering feature not implemented. */
export const unsupportedPackKind = (kind: string) => unsupportedPackKinds.has(kind);
/** Installed pack recipes; a new array whenever the pack changes. */
export const packProgramList = () => packList;
export function subscribePackPrograms(listener: () => void) {
  packListeners.add(listener);
  return () => void packListeners.delete(listener);
}
/** True for a recipe that is compiled in or installed from the content pack. */
export const knownProgramKind = (kind: string) => compiledKinds.has(kind) || packPrograms.has(kind);
/** Identifier form of content-pack recipes, which saved projects may name. */
export const packProgramKind = (kind: string) =>
  packKindPattern.test(kind) && !compiledKinds.has(kind);

export const portedShader = (kind: string): OriginalProgram | undefined =>
  programs.get(kind) ?? packPrograms.get(kind);
export const hasPortedShader = (kind: string) => programs.has(kind) || packPrograms.has(kind);

// Only the host interface changes. The imported transition body retains its equations,
// timing, branches and sample loops. Original file hashes are stored in the manifest.
export function fragmentSource(
  body: string,
  sourceOrientation = false,
  inputFlips = [sourceOrientation],
) {
  return `#version 300 es
precision highp float;
precision highp int;
#define iResolutionOrig originalResolution
#define FUNCNAME transition
#define u_total_len u_total_time
#define u_current_pos u_global_time
#define param_global_time u_global_time
#define param_total_time u_total_time
#define param_total_len u_total_time
#define param_current_pos u_global_time
#define param_frame_rate u_frame_rate
#define INPUT(p) INPUT1(p)
${Array.from({ length: 8 }, (_, i) => `#define INPUT${i + 1}(p) texture(input${String.fromCharCode(65 + i)},${inputFlips[i] ? 'vec2((p).x,1.-(p).y)' : 'p'})`).join('\n')}
#define texture2D texture
uniform sampler2D inputA;
uniform float hostKnobs[8];uniform float hostSpeed,hostPower,hostGradual;uniform bool hostRGB,hostBlur;uniform int effectMaskMode;uniform vec2 effectMaskCenter,effectMaskSize;
uniform float hostMotionSign; uniform bool hostTransparentEdges;
uniform sampler2D hostOriginal;
uniform float host_strength;
uniform sampler2D inputB;
uniform sampler2D inputC,inputD,inputE,inputF,inputG,inputH;
uniform float u_global_time;
uniform float u_total_time;
uniform float u_frame_rate;
uniform vec2 host_eye;
uniform float host_curve1,host_curve2,host_curve3,host_curve4,host_curve5,host_curve6;
uniform vec2 iResolution;
uniform vec2 originalResolution;
in vec2 portUV;
out vec4 portColor;
${body.replace(/PREFIX\(\s*(\w+)\s*\)/g, 'param_$1').replace(/precision\s+mediump\s+float\s*;/g, 'precision highp float;')}
void main(){
vec2 point=(floor(gl_FragCoord.xy)+vec2(.5))/iResolution;
${sourceOrientation ? 'point.y=(iResolution.y-floor(gl_FragCoord.y)-.5)/iResolution.y;' : ''}
vec4 result=transition(point);

#ifdef SHRAPWILL_MOTION_STRENGTH
portColor=result;
#elif defined(SHRAPWILL_LAYER_STRENGTH)
portColor=hostTransparentEdges || host_strength>=1.?result:mix(texture(hostOriginal,portUV),clamp(result,0.,1.),host_strength);
#else
portColor=host_strength>=1.?result:mix(texture(hostOriginal,portUV),clamp(result,0.,1.),host_strength);
#endif
if(effectMaskMode!=0){vec2 d=abs((portUV-effectMaskCenter)/effectMaskSize)*2.;bool inside=abs(effectMaskMode)==1?dot(d,d)<=1.:max(d.x,d.y)<=1.;if(inside==(effectMaskMode<0))portColor=texture(hostOriginal,portUV);}
}`;
}
