import presets from '../library/catalog/animation-presets.json';
import type { Clip } from '../../types';
import { contentLibrary, type ContentMotion } from '../../services/desktop/contentLibrary';
import { effectivePictureSettings } from './pictureSettings';
import { propertiesAt } from './keyframes';
export const animationPresets = presets;
export type AnimationOption = {
  id: string;
  name: string;
  scene: string;
  curves: Record<string, number[][]>;
  unavailable?: string;
};
export function isTitleMotion(preset: { id: string; titles?: boolean }) {
  return preset.id.startsWith('motion:text:') || preset.titles === true;
}

/** Picture presets shared by the motion and keyframe browsers on all visual clips. */
export function animationOptions(
  scene: string,
  motions: readonly ContentMotion[] = contentLibrary().motions,
): AnimationOption[] {
  return [
    ...presets.filter((p) => p.scene === scene),
    ...motions.filter((p) => p.scene === scene && !isTitleMotion(p)),
  ];
}
function findPreset(id: string): AnimationOption | undefined {
  if (!id) return undefined;
  const preset =
    presets.find((p) => p.id === id) ?? contentLibrary().motions.find((p) => p.id === id);
  return preset && !('unavailable' in preset && preset.unavailable) ? preset : undefined;
}
export function pictureAt(clip: Clip, frame: number, fps: number) {
  const local = frame - clip.start;
  const props = propertiesAt(effectivePictureSettings(clip.props), local / fps);
  const scalarMotion =
    !props.originalEffect &&
    (props.shake > 0 || props.wave > 0) &&
    (props.transparentEffectEdges ||
      props.effectLoop ||
      (props.effectDirection && props.effectDirection !== 'original'));
  const range = props.effectRange;
  const active = !props.effectDisabled && (!range || (local >= range[0] && local < range[1]));
  return {
    ...props,
    ...(scalarMotion
      ? {
          originalEffect: 'shrapwill_spatial_motion',
          effectKnobs: [props.shake, props.wave],
          shake: 0,
          wave: 0,
        }
      : {}),
    effectStrength: active ? Math.max(0, Math.min(1, props.effectStrength ?? 1)) : 0,
  };
}

export function animatedPicture(
  clip: Clip,
  frame: number,
  width: number,
  height: number,
  fps = 30,
) {
  const motion = animationAt(clip, frame);
  const base = pictureAt(clip, frame, fps);
  return {
    motion,
    props: {
      ...base,
      x: base.x + motion.x * width,
      y: base.y + motion.y * height,
      rotation: base.rotation + motion.rotation,
      opacity: base.opacity * motion.opacity,
    },
  };
}
export function animationAt(clip: Pick<Clip, 'props' | 'start' | 'duration'>, frame: number) {
  const result = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };
  const a = clip.props.animation;
  if (!a) return result;
  const elapsed = frame - clip.start;
  const duration = Math.min(a.frames, clip.duration / 2);
  for (const [id, progress] of [
    [a.loopPreset ?? '', (elapsed % a.frames) / a.frames],
    [a.keyframe, elapsed / Math.min(a.keyframeFrames ?? clip.duration, clip.duration)],
    [a.comboPreset ?? '', elapsed / Math.min(a.comboFrames ?? clip.duration, clip.duration)],
    [a.inPreset, elapsed / duration],
    [a.outPreset, (elapsed - clip.duration + duration) / duration],
  ] as const) {
    const preset = findPreset(id);
    if (!preset) continue;
    const t = Math.max(0, Math.min(1, progress));
    for (const [key, points] of Object.entries(preset.curves)) {
      if (points.length < 2) continue;
      const pair = points.slice(1).findIndex((p) => t <= p[0]);
      const index = pair < 0 ? points.length - 2 : pair;
      const [left, right] = [points[index], points[index + 1]];
      const v =
        left[1] +
        (right[1] - left[1]) *
          Math.max(0, Math.min(1, (t - left[0]) / Math.max(1e-9, right[0] - left[0])));
      if (key === 'Position_x') result.x += v - 0.5;
      if (key === 'Position_y') result.y += v - 0.5;
      if (key === 'Scale_x') result.scaleX *= v / 100;
      if (key === 'Scale_y') result.scaleY *= v / 100;
      if (key === 'Rotation') result.rotation += v;
      if (key === 'Opacity') result.opacity *= v / 100;
    }
  }
  return result;
}
