import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    // Deterministic local-time behaviour for any test that relies on the process zone.
    env: { TZ: 'UTC' },
  },
});
