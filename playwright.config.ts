import { defineConfig } from '@playwright/test';

// On GitHub the tests run against built pages, on several machines at once
// (.github/workflows/android.yml). A small file server feeds them, so tests side by side do
// not make each other time out, as they do on one development server.
const github = !!process.env['GITHUB_ACTIONS'];

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // GitHub's machines have no graphics card, and the 3D start screen is slow on them.
  expect: { timeout: github ? 15_000 : 5_000 },
  // One test at a time. Several specs drive the OCR engine and the map/price
  // fetches, and two browsers against the same dev server make them time out on
  // elements that are simply still loading: parallel workers produce failures
  // that do not exist when the suite runs serially.
  workers: github ? 4 : 1,
  fullyParallel: github,
  forbidOnly: github,
  // A slow answer from the network is not a broken page. A test that needed it is still named.
  retries: github ? 1 : 0,
  reporter: github ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4200',
    trace: 'on-first-retry',
    // GitHub's machines have Chrome already: nothing to download.
    ...(github ? { channel: 'chrome' } : {}),
  },
  webServer: {
    command: github
      ? 'node scripts/serve-spa.mjs dist/e2e/browser 4200'
      : 'npm run start -- --host 127.0.0.1 --port 4200',
    url: 'http://127.0.0.1:4200',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
