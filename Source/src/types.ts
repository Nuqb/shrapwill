import type { TitleTemplate } from './titleTemplate';

export interface FrameRate {
  num: number;
  den: number;
}
export interface MediaAsset {
  id: string;
  path: string;
  name: string;
  kind: 'video' | 'audio' | 'image';
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  previewPath: string | null;
  thumbnailPath: string | null;
  waveform: number[];
  missing: boolean;
  /** Codec with an alpha layer (`vp8`/`vp9`), or `image` for transparent stills. */
  alphaCodec?: string;
  /** Timeline artwork derived from the media; absent until it is prepared. */
  analysis?: MediaAnalysis;
}
/** Matches `MEDIA_ANALYSIS_VERSION` in the core; older artwork is regenerated. */
export const MEDIA_ANALYSIS_VERSION = 3;
export interface MediaAnalysis {
  version: number;
  filmstrip?: Filmstrip;
}
/** Evenly spaced frames tiled left to right, `chunkFrames` per image. */
export interface Filmstrip {
  /** One image per chunk; empty while that chunk is still being prepared. */
  chunks: string[];
  frames: number;
  chunkFrames: number;
  tileWidth: number;
  tileHeight: number;
}
export interface AudioSettings {
  enabled?: Record<string, boolean>;
  hissNoiseVolume?: number;
  humReduction?: number;
  channels: string;
  balance: number;
  pitch: number;
  equalizer: number[];
  normalize: boolean;
  normalizeTarget?: number;
  duckFadeDuration?: number;
  duckFadePosition?: number;
  duckFadeSplit?: number;
  ducking: boolean;
  duckAmount: number;
  denoise: number;
  reverbReduction: number;
  windRemoval: boolean;
  hiss: number;
  dehum: number;
  deess: number;
  voiceFilter: string;
  voiceCharacter: string;
}
export interface Properties {
  puppet?: import('./features/puppet/rig').PuppetRig;
  video?: VideoSettings;
  animation?: AnimationSettings;
  speed?: SpeedSettings;
  audio?: AudioSettings;
  grade?: ColorGrade;
  x: number;
  y: number;
  scale: number;
  /** Explicit vertical scale; absent clips use scale × video.heightScale. */
  scaleY?: number;
  anchorX?: number;
  anchorY?: number;
  cornerRadius?: number;
  rotation: number;
  opacity: number;
  /** Layer blend mode (see `features/preview/blend.ts`); absent or empty means Normal. */
  blendMode?: string;
  /** Keyframed picture properties; keyed properties ignore their static values. */
  keyframes?: Keyframes;
  /** Shape mask relative to the picture (Mask panel). */
  shapeMask?: ShapeMask;
  cropLeft: number;
  cropPreset?: string;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  tint: number;
  sepia: number;
  invert: number;
  posterize: number;
  mosaic: number;
  rgbSplit: number;
  shake: number;
  mirror: number;
  wave: number;
  vignette: number;
  scanlines: number;
  effectStyle: number;
  effectAmount: number;
  originalEffect: string;
  originalFilter: string;
  filterStrength: number;
  transparentEffectEdges?: boolean;
  effectLoop?: boolean;
  effectDirection?: 'original' | 'opposite' | 'both';
  effectDisabled?: boolean;
  effectSpeed?: number;
  effectPower?: number;
  effectGradual?: number;
  effectKnobs?: (number | null)[];
  letterboxCurves?: Partial<Record<'in' | 'out', Pick<Keyframe, 'ease' | 'curve'>>>;
  effectRgb?: boolean;
  effectBlur?: boolean;
  effectMask?: EffectMask;
  effectRange?: [number, number];
  effectStrength: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
  /** Frame-anchored mask, such as a split-screen cell. */
  mask?: ClipMask;
}
export type MaskShapeName = 'rectangle' | 'ellipse' | 'rounded_rectangle' | 'star' | 'heart';
/** Offsets and sizes are fractions of the placed picture; rotation in degrees. */
export interface ShapeMask {
  shape: MaskShapeName;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  radius: number;
  invert: boolean;
}
export type KeyedProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'scaleY'
  | 'anchorX'
  | 'anchorY'
  | 'rotation'
  | 'cornerRadius'
  | 'motionBlur'
  | 'shutterPhase'
  | 'shutterSamples'
  | 'opacity'
  | 'effectSpeed'
  | 'effectPower'
  | 'effectGradual'
  | 'effectStrength'
  | 'gainDb';
/** Curve names toward the next key; see `features/preview/easing.ts`. */
export type KeyframeEase =
  | ''
  | 'ease'
  | 'hold'
  | 'easeIn'
  | 'easeOut'
  | 'sineIn'
  | 'sineOut'
  | 'sineInOut'
  | 'glide'
  | 'expoIn'
  | 'expoOut'
  | 'expoInOut'
  | 'brake'
  | 'backIn'
  | 'backOut'
  | 'backInOut'
  | 'bounceOut'
  | 'bounceIn'
  | 'elasticOut'
  | 'elasticIn'
  | 'custom';
/** Drawn curve handles x1, y1, x2, y2, as in CSS `cubic-bezier`. */
export type CurveHandles = [number, number, number, number];
/** A key in clip-local seconds; `ease` (and `curve` when custom) shapes the change toward the next key. */
export interface Keyframe {
  at: number;
  value: number;
  ease?: KeyframeEase;
  curve?: CurveHandles;
}
export type Keyframes = Partial<Record<KeyedProperty, Keyframe[]>>;
/** Polygons in frame-normalized coordinates at a clip-local time (seconds). */
export interface MaskKey {
  at: number;
  opacity: number;
  paths: [number, number][][];
}
export interface ClipMask {
  keys: MaskKey[];
}
export interface EffectMask {
  shape: 'ellipse' | 'rectangle';
  x: number;
  y: number;
  width: number;
  height: number;
  invert: boolean;
}
export const videoDefaults: VideoSettings = {
  transformEnabled: true,
  compositingEnabled: true,
  flipHorizontal: false,
  flipVertical: false,
  heightScale: 1,
};
export interface VideoSettings {
  transformEnabled: boolean;
  compositingEnabled: boolean;
  flipHorizontal: boolean;
  flipVertical: boolean;
  heightScale: number;
  pathCurve?: boolean;
  motionBlur?: number;
  motionBlurEnabled?: boolean;
  footageBlurEnabled?: boolean;
  blurRange?: number;
  blurIntensity?: number;
  blurDirection?: 'centered' | 'forward' | 'backward';
  shutterPhase?: number;
  shutterSamples?: number;
}
export interface AnimationSettings {
  keyframe: string;
  inPreset: string;
  outPreset: string;
  loopPreset?: string;
  /** Clip motion replacing In and Out. */
  comboPreset?: string;
  comboFrames?: number;
  keyframeFrames?: number;
  frames: number;
}
export interface SpeedSettings {
  mediaId: string;
  sourceIn: number;
  duration: number;
  renderedDuration: number;
  rate: number;
  reverse: boolean;
  maintainPitch: boolean;
  points: number[][];
}
export interface ColorGrade {
  hdrWheels?: number[][];
  lutStrength?: number;
  sharpen?: number;
  vignetteSettings?: number[];
  enabled?: Record<string, boolean>;
  secondaryCurves?: number[][];
  exposure: number;
  vibrance: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  hsl: number[][];
  curves: number[][];
  wheels: number[][];
}
export interface Title {
  caption?: { id: string; name: string } | null;
  text: string;
  style: string;
  fontSize: number;
  color: string;
  imagePath: string | null;
  /** Layered animated design; absent for static titles. */
  template?: TitleTemplate;
  /** Formatting over a static title's style; absent when untouched. */
  format?: Partial<TitleFormat>;
}
export type TitleTextCase = '' | 'upper' | 'lower' | 'title';
export type TitleAlign = '' | 'left' | 'center' | 'right';
export type TitleVerticalAnchor = 'style' | 'top' | 'middle' | 'bottom';
export type TitlePathKind = 'straight' | 'archUp' | 'archDown' | 'circle' | 'wave' | 'bezier';
/** Optional values follow the title's style when absent. Lengths are 1080p canvas pixels. */
export type TitleFill =
  | { kind: 'solid' }
  | { kind: 'gradient'; angle: number; stops: { position: number; color: string }[] }
  | { kind: 'texture'; image: string };

export interface TitleFormat {
  fill?: TitleFill | null;
  fillOpacity?: number | null;
  fontFamily: string;
  bold?: boolean | null;
  italic: boolean;
  underline: boolean;
  letterSpacing?: number | null;
  /** Line height as a multiple of the font size. */
  lineSpacing?: number | null;
  textCase: TitleTextCase;
  align: TitleAlign;
  /** First baseline as a fraction of the frame height. */
  vertical?: number | null;
  verticalAnchor: TitleVerticalAnchor;
  background: { enabled: boolean; color: string; opacity: number; radius: number; spread: number };
  outline: { enabled: boolean; color: string; width: number; opacity: number; blur: number };
  shadow: {
    enabled: boolean;
    color: string;
    opacity: number;
    blur: number;
    distance: number;
    angle: number;
  };
  glow: { enabled: boolean; color: string; intensity: number; range: number };
  path: { kind: TitlePathKind; strength: number; offset: number };
  perspective: {
    enabled: boolean;
    x: number;
    y: number;
    z: number;
    strength: number;
    blur: number;
  };
}
/** Automatic leveling proposed for one clip: `[clip-local seconds, dB]` volume changes. */
export interface ClipLeveling {
  id: string;
  /** Typical loudness (LUFS) at the clip's current volume; `null` when silent. */
  typical: number | null;
  /** Empty when the clip is already even. */
  keys: [number, number][];
}
/** Shared target (LUFS; `null` when every clip is silent) and per-clip changes. */
export interface LevelingReport {
  target: number | null;
  clips: ClipLeveling[];
}
export interface Clip {
  id: string;
  mediaId: string | null;
  name: string;
  start: number;
  duration: number;
  sourceIn: number;
  link: string | null;
  audioEnabled: boolean;
  props: Properties;
  title: Title | null;
  transition: { kind: string; frames: number } | null;
}
export type StaticTitle = {
  presetId?: string;
  picture?: TitlePicture;
  title: Title;
  seconds: number;
  x: number;
  y: number;
};
export type TitlePicture = Pick<
  Properties,
  | 'video'
  | 'scale'
  | 'scaleY'
  | 'anchorX'
  | 'anchorY'
  | 'cornerRadius'
  | 'rotation'
  | 'opacity'
  | 'blendMode'
  | 'keyframes'
  | 'animation'
> & { animationFps?: number };
export interface Track {
  textDefault?: StaticTitle;
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'text';
  locked: boolean;
  muted: boolean;
  visible: boolean;
  clips: Clip[];
}
export interface Project {
  version: number;
  magneticTimeline: boolean;
  autoRipple?: boolean;
  /** Clips on other tracks follow the main-track clip they sit over. */
  connectedClips?: boolean;
  id: string;
  name: string;
  width: number;
  height: number;
  fps: FrameRate;
  assets: MediaAsset[];
  tracks: Track[];
}
export interface RenderClip {
  /** Temporary title artwork requested by the inspector. */
  draftTitle?: Title;
  clip: Clip;
  trackId: string;
  kind: 'video' | 'audio';
  source: string;
  width: number;
  height: number;
  audible: boolean;
  previewReady: boolean;
}
export interface RenderPlan {
  playbackIndex?: PlaybackIndex | null;
  width: number;
  height: number;
  fps: FrameRate;
  duration: number;
  clips: RenderClip[];
}
export interface PlaybackIndex {
  order: number[];
  maxEnds: number[];
}
/** A content-library item shown in the player: its library id, section and cover art URL. */
export interface LibraryPreview {
  entryId: string;
  section: 'music' | 'sound-effects' | 'elements' | 'backgrounds';
  art?: string;
}
export type PreviewSource =
  | {
      name: string;
      path: string;
      kind: 'media';
      mediaKind: 'video' | 'audio' | 'image';
      mediaId: string;
      /** Set when previewing a content-library item that is not yet project media. */
      library?: LibraryPreview;
      requestId: string;
      plan: RenderPlan;
      frame: number;
      playing: boolean;
    }
  | {
      name: string;
      kind: 'title';
      requestId: string;
      plan: RenderPlan | null;
      frame: number;
      playing: boolean;
    }
  | {
      name: string;
      kind: 'template';
      requestId: string;
      plan: RenderPlan | null;
      frame: number;
      playing: boolean;
    }
  | {
      name: string;
      kind: 'preset';
      presetKind: 'transition' | 'filter' | 'effect';
      presetKey: string;
      strength?: number;
      transitionSeconds?: number;
      requestId: string;
      plan: RenderPlan | null;
      frame: number;
      playing: boolean;
    };
export type RenderedPreviewSource = Extract<PreviewSource, { plan: RenderPlan | null }>;
export const isRenderedSource = (source: PreviewSource | null): source is RenderedPreviewSource =>
  !!source && 'plan' in source;
export interface Snapshot {
  sessionId?: string;
  sequence?: number;
  project: Project;
  path: string | null;
  dirty: boolean;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  canPaste: boolean;
  render: RenderPlan | null;
}
export interface Job {
  id: string;
  kind: string;
  label: string;
  progress: number;
  status: string;
  message: string | null;
  path: string | null;
}
export type Edit = { type: string; [key: string]: unknown };
export const defaults: Properties = {
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  opacity: 1,
  cropLeft: 0,
  cropRight: 0,
  cropTop: 0,
  cropBottom: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  warmth: 0,
  tint: 0,
  sepia: 0,
  invert: 0,
  posterize: 0,
  mosaic: 0,
  rgbSplit: 0,
  shake: 0,
  mirror: 0,
  wave: 0,
  vignette: 0,
  scanlines: 0,
  effectStyle: 0,
  effectAmount: 0,
  originalEffect: '',
  originalFilter: '',
  filterStrength: 1,
  effectStrength: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
};
export const fpsOf = (fps: FrameRate) => fps.num / fps.den;
export const durationOf = (p: Project) =>
  Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
export const seconds = (frame: number, fps: FrameRate) => (frame * fps.den) / fps.num;
export function timecode(frame: number, fps: FrameRate) {
  const rate = Math.round(fpsOf(fps));
  const s = Math.floor(frame / rate);
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(frame % rate).padStart(2, '0')}`;
}
export function emptySnapshot(): Snapshot {
  return {
    project: {
      version: 1,
      magneticTimeline: false,
      id: 'preview',
      name: 'Untitled project',
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      assets: [],
      tracks: [
        {
          id: 'v1',
          name: 'Video 1',
          kind: 'video',
          locked: false,
          muted: false,
          visible: true,
          clips: [],
        },
        {
          id: 'a1',
          name: 'Audio 1',
          kind: 'audio',
          locked: false,
          muted: false,
          visible: true,
          clips: [],
        },
      ],
    },
    path: null,
    dirty: false,
    revision: 0,
    canUndo: false,
    canRedo: false,
    canPaste: false,
    render: null,
  };
}
