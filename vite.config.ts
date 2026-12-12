import { defineConfig } from 'vitest/config';
import { arnisBridge } from './scripts/arnis-plugin.ts';

export default defineConfig({
  base: './',
  plugins: [arnisBridge()],
  build: {
    target: 'es2022',
    // Let a new game build reuse the cached WebGL library.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ }] } },
    },
    chunkSizeWarningLimit: 1500,
  },
  // Several suites benchmark wall-clock tick budgets. Keep the simulation workers from competing
  // with dozens of concurrent transforms and world generators on high-core-count machines.
  test: { environment: 'node', include: ['src/**/*.test.ts'], maxWorkers: 4 },
});
