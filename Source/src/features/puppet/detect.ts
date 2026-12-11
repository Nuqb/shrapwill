import { suggestPins, type Detail, type Landmark, type Subject } from './landmarks';

export async function detectPins(
  image: HTMLImageElement,
  subject: Subject,
  detail: Detail,
  signal: AbortSignal,
) {
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  const bitmap = await createImageBitmap(image, {
    resizeWidth: Math.max(1, Math.round(image.naturalWidth * scale)),
    resizeHeight: Math.max(1, Math.round(image.naturalHeight * scale)),
  });
  if (signal.aborted) {
    bitmap.close();
    signal.throwIfAborted();
  }
  const worker = new Worker('/puppet-runtime/landmark-worker.js');
  try {
    const { points, interior } = await new Promise<{ points: Landmark[]; interior?: Landmark[] }>(
      (resolve, reject) => {
        signal.addEventListener('abort', cancel, { once: true });
        function cancel() {
          reject(new DOMException('Cancelled', 'AbortError'));
        }
        function finish() {
          signal.removeEventListener('abort', cancel);
        }
        worker.onerror = (e) => {
          finish();
          reject(Error(e.message || 'The pin detector could not start.'));
        };
        worker.onmessage = ({ data }) => {
          finish();
          if (data.error) reject(Error(data.error));
          else resolve(data);
        };
        const url = (path: string) => new URL(path, location.href).href;
        worker.postMessage(
          {
            bitmap,
            subject,
            vision: url('/puppet-runtime/vision.js'),
            wasm: {
              wasmLoaderPath: url('/puppet-runtime/vision_wasm_internal.js'),
              wasmBinaryPath: url('/puppet-runtime/vision_wasm_internal.wasm'),
            },
            model: url(
              '/puppet-models/' +
                (subject === 'body' ? 'pose_landmarker_lite' : 'hand_landmarker') +
                '.task',
            ),
          },
          [bitmap],
        );
      },
    );
    const pins = suggestPins(points, subject, detail);
    if (pins.length || !interior?.length) return pins;
    return interior.map(({ x, y }, i) => ({
      label: i === 0 ? 'Upper silhouette' : 'Center silhouette',
      x,
      y,
      radius: i === 0 ? 0.18 : 0.27,
      travel: i === 0 ? 1 : 0,
    }));
  } finally {
    worker.terminate();
    bitmap.close();
  }
}
