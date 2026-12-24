import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const clientDir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

export default defineConfig({
  root: clientDir,
  plugins: [react()],
  build: {
    outDir: path.resolve(clientDir, '..', 'dist'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:4000',
        ws: true,
      },
    },
  },
});
