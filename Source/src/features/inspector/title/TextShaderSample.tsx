import { useEffect, useRef } from 'react';
import { paintArt } from '../../library/art/renderer';

export function TextShaderSample({ kind }: { kind: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let request = 0;
    const start = performance.now();
    const draw = (now: number) => {
      if (!canvas.current) return;
      const frame = Math.min(29, Math.floor(((now - start) % 1400) * 0.03));
      paintArt(canvas.current, { text: true, props: { originalEffect: kind }, duration: 1, frame });
      request = requestAnimationFrame(draw);
    };
    request = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(request);
  }, [kind]);
  return (
    <canvas
      className="animation-preset-art"
      width="128"
      height="72"
      ref={canvas}
      aria-hidden="true"
    />
  );
}
