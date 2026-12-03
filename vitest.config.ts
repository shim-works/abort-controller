import { defineConfig } from 'vitest/config';

/**
 * Real browsers, as fetch and spackle: Playwright Chromium and WebKit. Neither
 * reaches the Chrome 38 / Safari 7.1 floor; the emulator bench (bench/) covers
 * old engines with the same bench/spec.js.
 */
export default defineConfig({
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    browser: {
      enabled: true,
      provider: 'playwright',
      headless: true,
      screenshotFailures: false,
      instances: [{ browser: 'chromium' }, { browser: 'webkit' }],
    },
  },
});
