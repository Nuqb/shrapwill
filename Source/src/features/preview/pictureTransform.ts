import type { RenderClip, RenderPlan } from '../../types';
import { animatedPicture } from './animation';
import { propertyValue } from './keyframes';
import { fullFrame } from './effectLayer';

type Picture = ReturnType<typeof animatedPicture>;
type FrameSize = Pick<RenderPlan, 'width' | 'height'>;
const corners = [
  [0, 0],
  [1, 0],
  [0, 1],
  [0, 1],
  [1, 0],
  [1, 1],
];

function geometry(picture: Picture, cropped: number[], frame: FrameSize) {
  const { motion, props } = picture;
  const fit = Math.min(frame.width / cropped[0], frame.height / cropped[1]);
  const sx = props.scale * motion.scaleX;
  const sy = propertyValue(props, 'scaleY') * motion.scaleY;
  const angle = (props.rotation * Math.PI) / 180;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const ax = props.anchorX ?? 0,
    ay = props.anchorY ?? 0;
  return {
    w: cropped[0] * fit * sx,
    h: cropped[1] * fit * sy,
    x: props.x + ax - (ax * sx * cos - ay * sy * sin),
    y: props.y + ay - (ax * sx * sin + ay * sy * cos),
    cos,
    sin,
  };
}

function inverse(g: ReturnType<typeof geometry>, frame: FrameSize) {
  return [
    ((frame.width / 2) * g.cos) / g.w,
    ((-frame.width / 2) * g.sin) / g.h,
    0,
    ((-frame.height / 2) * g.sin) / g.w,
    ((-frame.height / 2) * g.cos) / g.h,
    0,
    0.5 - (g.x * g.cos + g.y * g.sin) / g.w,
    0.5 - (-g.x * g.sin + g.y * g.cos) / g.h,
    1,
  ];
}

export function pictureGeometry(rc: RenderClip, picture: Picture, frame: FrameSize) {
  const p = picture.props;
  const rect = [1 - p.cropLeft - p.cropRight, 1 - p.cropTop - p.cropBottom];
  const cropped = [rc.width * rect[0], rc.height * rect[1]];
  return { rect, cropped, current: geometry(picture, cropped, frame) };
}

export function pictureTransform(input: {
  rc: RenderClip;
  picture: Picture;
  frame: FrameSize;
  at: number;
  fps: number;
}) {
  const { rc, picture, frame, at, fps } = input;
  const cp = picture.props;
  const { rect, cropped, current } = pictureGeometry(rc, picture, frame);
  const exposure = cp.video?.motionBlurEnabled ? (cp.video.motionBlur ?? 0.5) : 0;
  const keys = rc.clip.props.keyframes;
  const moves =
    rc.clip.props.animation ||
    (['x', 'y', 'scale', 'scaleY', 'anchorX', 'anchorY', 'rotation'] as const).some(
      (key) => (keys?.[key]?.length ?? 0) > 1,
    );
  const blur =
    exposure > 0 && moves
      ? new Float32Array(
          Array.from({ length: cp.video?.shutterSamples ?? 3 }, (_, i) => {
            const phase = (cp.video?.shutterPhase ?? -360 * exposure) / 360;
            return phase + (exposure * i) / ((cp.video?.shutterSamples ?? 3) - 1);
          }).flatMap((offset) => {
            const sampled =
              offset === 0
                ? current
                : geometry(
                    animatedPicture(
                      rc.clip,
                      Math.min(
                        rc.clip.start + rc.clip.duration - 1,
                        Math.max(rc.clip.start, at + offset),
                      ),
                      frame.width,
                      frame.height,
                      fps,
                    ),
                    cropped,
                    frame,
                  );
            return inverse(sampled, frame);
          }),
        )
      : null;
  const vertices = blur
    ? fullFrame
    : new Float32Array(
        corners.flatMap(([x, y]) => {
          const px = (x - 0.5) * current.w,
            py = (y - 0.5) * current.h;
          return [
            (px * current.cos - py * current.sin + current.x) / (frame.width / 2),
            -(px * current.sin + py * current.cos + current.y) / (frame.height / 2),
            cp.cropLeft + (cp.video?.flipHorizontal ? 1 - x : x) * rect[0],
            cp.cropTop + (cp.video?.flipVertical ? 1 - y : y) * rect[1],
          ];
        }),
      );
  return { vertices, blur, cropped };
}

export function bindPictureTransform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  transform?: ReturnType<typeof pictureTransform>,
  props?: Picture['props'],
) {
  const blur = transform?.blur;
  gl.uniform1i(gl.getUniformLocation(program, 'transformSamples'), blur ? blur.length / 9 : 1);
  const radius = props?.cornerRadius ?? 0;
  const [w, h] = transform?.cropped ?? [1, 1];
  gl.uniform3f(gl.getUniformLocation(program, 'roundedPicture'), w, h, radius * Math.min(w, h));
  if (blur) {
    gl.uniformMatrix3fv(gl.getUniformLocation(program, 'blurSamples[0]'), false, blur);
    gl.uniform2f(
      gl.getUniformLocation(program, 'blurFlip'),
      props?.video?.flipHorizontal ? 1 : 0,
      props?.video?.flipVertical ? 1 : 0,
    );
  }
}
