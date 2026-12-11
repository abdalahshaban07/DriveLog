import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // One test at a time. Several specs drive the OCR engine and the map/price
  // fetches, and two browsers against the same dev server make them time out on
  // elements that are simply still loading: parallel workers produce failures
  // that do not exist when the suite runs serially.
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:4200',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run start -- --host 127.0.0.1 --port 4200',
    url: 'http://127.0.0.1:4200',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
