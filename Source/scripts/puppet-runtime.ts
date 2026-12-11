import fs from 'node:fs';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

// Serve the same unmodified Emscripten classic script in development and packaged WebView2.
const root = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url);
const files = new Map([
  ['puppet-runtime/vision.js', 'vision_bundle.mjs'],
  ['puppet-runtime/vision_wasm_internal.js', 'wasm/vision_wasm_internal.js'],
  ['puppet-runtime/vision_wasm_internal.wasm', 'wasm/vision_wasm_internal.wasm'],
]);

export function puppetRuntime(): Plugin {
  return {
    name: 'local-puppet-runtime',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = files.get((req.url ?? '').split('?')[0].slice(1));
        if (!name) return next();
        res.setHeader(
          'Content-Type',
          name.endsWith('.wasm') ? 'application/wasm' : 'application/javascript',
        );
        fs.createReadStream(fileURLToPath(new URL(name, root)))
          .on('error', next)
          .pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, name] of files)
        this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(new URL(name, root)) });
    },
  };
}
