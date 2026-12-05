import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages serves from /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  build: {
    // three.js alone is ~530 kB minified (~135 kB gzipped); the app chunk is far below this.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Libraries change far less often than the app, so browsers keep them cached across deploys.
        manualChunks: { three: ['three'], react: ['react', 'react-dom'] },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
