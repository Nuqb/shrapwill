import type { Properties } from '../../types';
import { propertiesAt, writePropertiesAt } from '../preview/keyframes';

export type CropBox = { x: number; y: number; w: number; h: number };
export const cropRatios: Record<string, number> = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '9:16': 9 / 16,
  '1:1': 1,
  '3:4': 3 / 4,
  '21:9': 21 / 9,
  '4:5': 4 / 5,
};

const sameRatio = (a: number, b: number) => Math.abs(a / b - 1) < 0.001;

export function initialCropPreset(props: Properties, box: CropBox, sourceRatio: number) {
  if (props.cropPreset) return props.cropPreset;
  if (box.w === 1 && box.h === 1) return 'Free';
  const ratio = (sourceRatio * box.w) / box.h;
  return (
    Object.keys(cropRatios).find((name) => sameRatio(ratio, cropRatios[name])) ??
    (sameRatio(ratio, sourceRatio) ? 'Original' : 'Free')
  );
}

export function croppedProperties(input: {
  props: Properties;
  crop: CropBox;
  preset: string;
  frameRatio: number;
  cursor: { at: number; tolerance: number };
}) {
  const { props, crop, preset, frameRatio, cursor } = input;
  const margins = {
    cropPreset: preset,
    cropLeft: crop.x,
    cropRight: Math.max(0, 1 - crop.x - crop.w),
    cropTop: crop.y,
    cropBottom: Math.max(0, 1 - crop.y - crop.h),
  };
  if (!sameRatio(crop.w / crop.h, frameRatio) || props.video?.transformEnabled === false)
    return { ...props, ...margins };

  const shown = propertiesAt(props, cursor.at);
  return writePropertiesAt(
    props,
    shown,
    {
      ...shown,
      ...margins,
      x: 0,
      y: 0,
      scale: 1,
      scaleY: shown.scaleY !== undefined ? 1 : undefined,
      ...(props.video && { video: { ...props.video, heightScale: 1 } }),
    },
    cursor,
  );
}
