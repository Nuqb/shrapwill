import type { ActionContext } from './types';
import type { VideoEffectPreset } from '../../features/library/videoEffects';
import type { Clip } from '../../types';

export function videoEffectEdit(clip: Clip, effect: VideoEffectPreset, strength: number) {
  const {
    mosaic,
    rgbSplit,
    shake,
    mirror,
    wave,
    vignette,
    scanlines,
    effectStyle,
    effectAmount,
    originalEffect,
  } = effect;
  return {
    type: 'properties' as const,
    id: clip.id,
    props: {
      ...clip.props,
      mosaic,
      rgbSplit,
      shake,
      mirror,
      wave,
      vignette,
      scanlines,
      effectStyle,
      effectAmount,
      originalEffect,
      effectKnobs: undefined,
      letterboxCurves: undefined,
      effectSpeed: undefined,
      effectPower: undefined,
      effectGradual: undefined,
      effectRgb: undefined,
      effectBlur: undefined,
      effectMask: undefined,
      effectDisabled: undefined,
      effectLoop: undefined,
      effectDirection: undefined,
      transparentEffectEdges: undefined,
      effectRange: undefined,
      keyframes: clip.props.keyframes
        ? {
            ...clip.props.keyframes,
            effectSpeed: undefined,
            effectPower: undefined,
            effectGradual: undefined,
            effectStrength: undefined,
          }
        : undefined,
      effectStrength: strength,
    },
  };
}

export function applyVideoEffect(ctx: ActionContext, effect: VideoEffectPreset) {
  const { selectedClip, selectedTrack, notify, edit, setSource } = ctx;
  if (!selectedClip || selectedTrack?.kind === 'audio') {
    notify('Select a video or image clip to apply an effect.');
    return;
  }
  setSource(null);
  void edit(videoEffectEdit(selectedClip, effect, ctx.presetTuning.effectStrength));
}
