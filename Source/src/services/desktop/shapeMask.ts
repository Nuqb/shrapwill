import type { ClipMask, Properties } from '../../types';
import { call } from './client';

export function previewShapeMask(props: Properties, media: number[], frame: number[]) {
  return call<ClipMask>('preview_shape_mask', { props, media, frame });
}
