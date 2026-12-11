import { call } from './client';
import type { VideoSettings } from '../../types';
export const previewFootageBlur = (id: string, v: VideoSettings) =>
  call<string>('preview_footage_blur', {
    id,
    range: v.blurRange ?? 40,
    intensity: v.blurIntensity ?? 50,
    direction: v.blurDirection ?? 'centered',
  });
