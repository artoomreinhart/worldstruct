import { defineConfig } from 'vitest/config';
import { arnisBridge } from './scripts/arnis-plugin.ts';

export default defineConfig({
  base: './',
  plugins: [arnisBridge()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
