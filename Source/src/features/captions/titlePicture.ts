import { defaults, type Properties, type StaticTitle, type TitlePicture } from '../../types';

export function titlePicture(props: Properties, fps: number): TitlePicture {
  const {
    video,
    scale,
    scaleY,
    anchorX,
    anchorY,
    cornerRadius,
    rotation,
    opacity,
    blendMode,
    animation,
  } = props;
  const { gainDb, effectSpeed, effectStrength, effectPower, effectGradual, ...pictureKeys } =
    props.keyframes ?? {};
  return {
    video,
    scale,
    scaleY,
    anchorX,
    anchorY,
    cornerRadius,
    rotation,
    opacity,
    blendMode,
    keyframes: Object.values(pictureKeys).some((keys) => keys?.length) ? pictureKeys : undefined,
    animation,
    animationFps: animation ? fps : undefined,
  };
}

export function titleProperties(preset: StaticTitle): Properties {
  return { ...defaults, ...preset.picture, x: preset.x, y: preset.y };
}
