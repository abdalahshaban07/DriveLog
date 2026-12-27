import { defineConfig } from '@playwright/test';

/** Drives the installed Android app over adb. Needs a running device or emulator. */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  // One phone, one app: every test continues from the state the last one left.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  outputDir: '../test-results/native',
  reporter: [['list']],
});
