import { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../../bridge';
import type { MediaAsset } from '../../types';

export function freezeCropFrame(source: HTMLImageElement | HTMLVideoElement | undefined) {
  if (!source) return;
  const [width, height] =
    source instanceof HTMLVideoElement
      ? [source.videoWidth, source.videoHeight]
      : [source.naturalWidth, source.naturalHeight];
  if (!width || !height) return;
  const scale = Math.min(1, 1920 / Math.max(width, height));
  const frame = document.createElement('canvas');
  frame.width = Math.max(1, Math.round(width * scale));
  frame.height = Math.max(1, Math.round(height * scale));
  const context = frame.getContext('2d');
  if (!context) return;
  try {
    context.drawImage(source, 0, 0, frame.width, frame.height);
  } catch {
    return;
  }
  return frame;
}

export function CropMedia({
  asset,
  time,
  frozen,
  onPrepared,
}: {
  asset: MediaAsset;
  time: number;
  frozen?: HTMLCanvasElement;
  onPrepared: () => void;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const target = useRef<number | undefined>(undefined);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (frozen && canvas.current) {
      canvas.current.getContext('2d')?.drawImage(frozen, 0, 0);
      onPrepared();
    } else if (status !== 'loading') onPrepared();
  }, [frozen, onPrepared, status]);
  useEffect(() => {
    if (frozen || status !== 'loading') return;
    const timeout = setTimeout(() => setStatus('error'), 8000);
    return () => clearTimeout(timeout);
  }, [frozen, status]);
  if (frozen)
    return (
      <canvas ref={canvas} width={frozen.width} height={frozen.height} aria-label={asset.name} />
    );

  const reveal = (video: HTMLVideoElement) => {
    if (
      target.current !== undefined &&
      !video.seeking &&
      video.readyState >= 2 &&
      Math.abs(video.currentTime - target.current) < 0.002
    ) {
      setStatus('ready');
    }
  };
  return (
    <>
      {asset.kind === 'image' ? (
        <img
          src={assetUrl(asset.path)}
          alt={asset.name}
          draggable={false}
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
        />
      ) : (
        <video
          muted
          preload="auto"
          draggable={false}
          data-ready={status === 'ready'}
          src={assetUrl(asset.previewPath || asset.path)}
          onLoadedMetadata={({ currentTarget: video }) => {
            target.current = Math.min(time, Math.max(0, video.duration - 0.001));
            if (Math.abs(video.currentTime - target.current) >= 0.001)
              video.currentTime = target.current;
            else reveal(video);
          }}
          onLoadedData={({ currentTarget }) => reveal(currentTarget)}
          onSeeked={({ currentTarget }) => reveal(currentTarget)}
          onError={() => setStatus('error')}
        />
      )}
      {status === 'error' && (
        <span className="crop-preview-status" role="status">
          This media frame could not be loaded.
        </span>
      )}
    </>
  );
}
