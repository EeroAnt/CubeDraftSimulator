import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup.js'],
    environment: 'node',
    // Server logs are noisy; show them only for failing tests.
    silent: 'passed-only',
    // The server runs on real timers (200 ms message queue, 500 ms draft
    // loop), so whole drafts take a few seconds.
    testTimeout: 30000,
    hookTimeout: 15000,
  },
});
