import { useEffect, useRef, type RefObject } from 'react';
import { PortedPass } from '../preview/ported/PortedPass';
import { puppetProgram } from './shader';
import { nodDegrees, neckPivot, type PuppetRig } from './rig';

export function MotionOverlay({
  maxSide,
  image,
  surface,
  rig,
  onError,
  time,
}: {
  maxSide: number;
  image: HTMLImageElement;
  surface: RefObject<HTMLDivElement | null>;
  rig: PuppetRig;
  onError: () => void;
  time?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(rig);
  latest.current = rig;
  const poseTime = useRef(time);
  poseTime.current = time;
  useEffect(() => {
    const target = canvas.current!;
    const gl = target.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!gl) {
      onError();
      return;
    }
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    target.width = Math.max(1, Math.round(image.naturalWidth * scale));
    target.height = Math.max(1, Math.round(image.naturalHeight * scale));
    gl.viewport(0, 0, target.width, target.height);
    const pass = new PortedPass(gl);
    const texture = gl.createTexture();
    let frame = 0;
    const origin = performance.now();
    let drawnRig: PuppetRig | undefined, drawnTime: number | undefined;
    function draw(now: number) {
      const current = latest.current;
      const elapsed = poseTime.current ?? (now - origin) / 1000;
      if (poseTime.current !== undefined && drawnRig === current && drawnTime === elapsed) {
        frame = requestAnimationFrame(draw);
        return;
      }
      try {
        if (pass.ready(puppetProgram.kind, elapsed / current.period, true, current.period)) {
          pass.puppet = current;
          pass.bindSource(texture!);
          pass.apply(puppetProgram.kind, elapsed / current.period, current.period);
          drawnRig = current;
          drawnTime = elapsed;
          const phase = (1 - Math.cos((2 * Math.PI * elapsed) / current.period)) / 2;
          if (current.preset === 'local')
            current.pins.forEach((pin, i) => {
              if (!pin.local?.nod) return;
              const t = phase * pin.travel * current.amount;
              const angle = ((nodDegrees(pin.local) * Math.PI) / 180) * t;
              const [px, py] = neckPivot(pin.local);
              const aspect = image.naturalWidth / image.naturalHeight;
              const dx =
                px * (1 - Math.cos(angle)) +
                (py * Math.sin(angle)) / aspect +
                pin.local.offset[0] * t;
              const dy =
                py * (1 - Math.cos(angle)) -
                px * Math.sin(angle) * aspect +
                pin.local.offset[1] * t;
              surface.current?.style.setProperty('--nod-x-' + i, dx * 100 + '%');
              surface.current?.style.setProperty('--nod-y-' + i, dy * 100 + '%');
            });
          surface.current?.style.setProperty(
            '--puppet-phase',
            String(
              current.preset === 'local'
                ? (1 - Math.cos((2 * Math.PI * elapsed) / current.period)) / 2
                : Math.sin((2 * Math.PI * elapsed) / current.period),
            ),
          );
        }
        frame = requestAnimationFrame(draw);
      } catch {
        onError();
      }
    }
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
      const small = document.createElement('canvas');
      small.width = target.width;
      small.height = target.height;
      small.getContext('2d')!.drawImage(image, 0, 0, small.width, small.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
      frame = requestAnimationFrame(draw);
    } catch {
      onError();
    }
    return () => {
      cancelAnimationFrame(frame);
      surface.current?.style.removeProperty('--puppet-phase');
      pass.dispose();
      gl.deleteTexture(texture);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [image, surface, onError, maxSide]);
  return (
    <canvas aria-label="Animated puppet preview" ref={canvas} className="puppet-motion-overlay" />
  );
}
