import { test, expect } from '@playwright/test';

// The blank-screen guard: when the app bundle itself cannot load (a deploy removed the files the
// open page asks for), the shell reloads exactly once and then stops instead of looping.
test('a bundle that cannot load reloads once, never in a loop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let bundleRequests = 0;
  await page.route('**/main*.js', (route) => {
    bundleRequests += 1;
    return route.abort();
  });
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigations += 1;
    }
  });

  await page.goto('/');
  await expect.poll(() => bundleRequests, { timeout: 25_000 }).toBeGreaterThan(0);
  // one reload: the initial document plus the watchdog's retry
  await expect.poll(() => navigations, { timeout: 25_000 }).toBeGreaterThanOrEqual(2);

  const settled = navigations;
  await page.waitForTimeout(4_000);
  expect(navigations, 'the watchdog must not keep reloading').toBe(settled);
  expect(await page.evaluate(() => sessionStorage.getItem('drivelog.boot-reload'))).not.toBeNull();
});
