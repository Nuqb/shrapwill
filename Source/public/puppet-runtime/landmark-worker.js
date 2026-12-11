// A classic worker allows MediaPipe to load its bundled WASM glue with importScripts.
importScripts('./silhouette.js');
self.onmessage = async ({ data }) => {
  const { bitmap, wasm, vision, model, subject } = data;
  let detector;
  try {
    const { PoseLandmarker, HandLandmarker } = await import(vision);
    const options = {
      baseOptions: { modelAssetPath: model },
      runningMode: 'IMAGE',
      canvas: new OffscreenCanvas(1, 1),
    };
    const body = subject === 'body';
    detector = body
      ? await PoseLandmarker.createFromOptions(wasm, {
          ...options,
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          outputSegmentationMasks: false,
        })
      : await HandLandmarker.createFromOptions(wasm, {
          ...options,
          numHands: 1,
          minHandDetectionConfidence: 0.7,
          minHandPresenceConfidence: 0.7,
        });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const alpha = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    function readPose(input, offsetX = 0, offsetY = 0) {
      const result = detector.detect(input);
      try {
        const pixel = (p, w, h) =>
          Math.min(h - 1, Math.max(0, Math.floor(p.y * h))) * w +
          Math.min(w - 1, Math.max(0, Math.floor(p.x * w)));
        return (result.landmarks[0] || []).map((p) => {
          const x = (p.x * input.width - offsetX) / bitmap.width;
          const y = (p.y * input.height - offsetY) / bitmap.height;
          return {
            x,
            y,
            visibility: body ? p.visibility : undefined,
            foreground: alpha[pixel({ x, y }, bitmap.width, bitmap.height) * 4 + 3] > 64,
          };
        });
      } finally {
        result.close?.();
      }
    }
    let points = readPose(bitmap);
    const score = (pose) =>
      [0, 11, 12, 13, 14, 15, 16, 23, 24].filter((i) => {
        const p = pose[i];
        return (
          p?.foreground && p.visibility >= 0.72 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
        );
      }).length;
    if (body && score(points) < 3) {
      const interior = portraitSilhouette(bitmap);
      let source = bitmap,
        cropX = 0,
        cropY = 0;
      if (interior) {
        // An upright subject can occupy only a small part of a wide photo.
        // Reframe the actual pixels for a second anatomical prediction.
        const [upper, middle] = interior;
        const span = (middle.y - upper.y) * bitmap.height;
        const center = ((upper.x + middle.x) * bitmap.width) / 2;
        cropX = Math.max(0, Math.floor(center - span * 1.38));
        cropY = Math.max(0, Math.floor(upper.y * bitmap.height - span * 1.32));
        const right = Math.min(bitmap.width, Math.ceil(center + span * 1.38));
        const bottom = Math.min(bitmap.height, Math.ceil(middle.y * bitmap.height + span * 1.7));
        source = new OffscreenCanvas(right - cropX, bottom - cropY);
        source.getContext('2d').drawImage(bitmap, -cropX, -cropY);
        const framed = readPose(source, -cropX, -cropY);
        if (score(framed) > score(points)) points = framed;
      }
      if (score(points) < 3) {
        // Give the detector room below a cropped torso and lift shadows on dark portraits.
        const padded = new OffscreenCanvas(
          Math.ceil(source.width * 1.25),
          Math.ceil(source.height * 1.65),
        );
        const ctx = padded.getContext('2d');
        const left = Math.floor((padded.width - source.width) / 2);
        const top = Math.round(source.height * 0.08);
        ctx.fillStyle = '#262626';
        ctx.fillRect(0, 0, padded.width, padded.height);
        ctx.filter = 'brightness(1.45)';
        ctx.drawImage(source, left, top);
        const retry = readPose(padded, left - cropX, top - cropY);
        if (score(retry) > score(points)) points = retry;
      }
      self.postMessage({ points, interior });
    } else {
      self.postMessage({ points });
    }
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  } finally {
    detector?.close();
    bitmap.close();
  }
};
