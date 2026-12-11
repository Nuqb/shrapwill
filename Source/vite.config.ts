import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { puppetRuntime } from './scripts/puppet-runtime';
export default defineConfig({
  plugins: [react(), puppetRuntime()],
  server: { port: 1420, strictPort: true },
  clearScreen: false,
});
