import { defineConfig } from '@playwright/test';

/** Drives the installed Android app over adb. Needs a running device or emulator. */
export default defineConfig({
  testDir: './e2e',
  // Far above what any test needs: limits are there for one that hangs, not for a slow emulator.
  timeout: 300_000,
  // Ends before the job does, so the reasons are always printed.
  globalTimeout: 15 * 60_000,
  expect: { timeout: 60_000 },
  // One phone, one app: every test continues from the state the last one left.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  outputDir: '../test-results/native',
  reporter: [['list']],
});
