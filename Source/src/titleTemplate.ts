// Mirror of crates/core/src/model/title_template.rs. Coordinates are template-canvas pixels
// (origin top-left, y down); times are seconds on the template timeline.
export interface BlobRef {
  sha256: string;
  ext: string;
}
export type Interpolation = 'linear' | 'hold' | 'bezier';
export type BlendMode = 'normal' | 'screen' | 'add' | 'multiply';
export interface Keyframe {
  time: number;
  value: number;
  interpolation?: Interpolation;
  inSlope?: number;
  outSlope?: number;
}
export interface LayerTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
}
export interface LayerKeyframes {
  x?: Keyframe[];
  y?: Keyframe[];
  scaleX?: Keyframe[];
  scaleY?: Keyframe[];
  rotation?: Keyframe[];
  opacity?: Keyframe[];
}
export interface TemplateEffect {
  kind: string;
  params?: Record<string, number>;
}
interface LayerCommon {
  id?: string;
  start: number;
  end: number;
  transform?: Partial<LayerTransform>;
  keyframes?: LayerKeyframes;
  blend?: BlendMode;
  effects?: TemplateEffect[];
}
export interface TextRun {
  text: string;
  fontFamily: string;
  fontWeight?: number;
  italic?: boolean;
  fontSize: number;
  color: string;
  opacity?: number;
  /** Face-only opacity; 0 draws hollow text. */
  fillOpacity?: number;
  gradient?: { angle: number; stops: { offset: number; color: string }[] };
  /** Image fill of the face; replaces the color and gradient when installed. */
  texture?: { image: BlobRef; fill?: 'stretch' | 'tile'; width: number; height: number };
  /** Face blur radius in template pixels. */
  blur?: number;
  border?: {
    color: string;
    width: number;
    opacity?: number;
    blur?: number;
    gradient?: { angle: number; stops: { offset: number; color: string }[] };
  };
  shadow?: { color: string; opacity?: number; blur: number; dx: number; dy: number };
  glow?: { color: string; radius: number; opacity?: number };
}
export interface TextLayer extends LayerCommon {
  kind: 'text';
  runs: TextRun[];
  layout?: { align?: 'left' | 'center' | 'right'; charSpacing?: number; lineSpacing?: number };
  slot?: string;
  inAnim?: { id: string; duration: number };
  outAnim?: { id: string; duration: number };
}
export interface MediaLayer extends LayerCommon {
  kind: 'media';
  video: BlobRef;
  alpha?: BlobRef;
  width: number;
  height: number;
  sourceIn?: number;
  loop?: boolean;
  sourceDuration?: number;
}
export interface ShapeLayer extends LayerCommon {
  kind: 'shape';
  shape: 'rect' | 'ellipse';
  width: number;
  height: number;
  cornerRadius?: number;
  fill: string;
  fillOpacity?: number;
  stroke?: { color: string; width: number; opacity?: number };
}
export type TemplateLayer = TextLayer | MediaLayer | ShapeLayer;
export interface TextSlot {
  id: string;
  label: string;
  text: string;
}
export interface TemplateFont {
  family: string;
  style?: string;
  weight?: number;
  sha256: string;
  ext: string;
}
export interface TitleTemplate {
  version: 1;
  canvas: { width: number; height: number; fps: number };
  duration: number;
  posterTime?: number;
  layers: TemplateLayer[];
  slots?: TextSlot[];
  fonts?: TemplateFont[];
}
