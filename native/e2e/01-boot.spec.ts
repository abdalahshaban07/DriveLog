import { expect, PKG, test } from './app';

const APK = process.env['APK'] ?? '';
const APK_NEXT = process.env['APK_NEXT'] ?? '';

test.describe.configure({ mode: 'serial' });

test('a fresh install opens on the app, not on an error page', async ({ app }) => {
  app.uninstall();
  app.install(APK);
  const page = await app.launch();
  await expect(page.locator('app-root')).not.toBeEmpty({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).not.toContain('webview-update');
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 20_000 });
  app.shot('01-first-open');
  // No service worker inside the app: it would serve old files after an update.
  expect(
    await page.evaluate(
      async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    ),
  ).toBe(0);
});

test('a car is added, and is still there after the app is killed', async ({ app }) => {
  const page = app.page;
  await page.goto('https://localhost/setup');
  await page.getByRole('button', { name: /sample car|تجريبية/i }).click();
  await expect(page.locator('nav.nav')).toBeVisible();
  app.shot('02-home');
  app.forceStop();
  const again = await app.launch();
  await expect(again.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
});

test('a newer build installs on top and keeps the records', async ({ app }) => {
  app.install(APK_NEXT);
  const page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  expect(app.sh(`dumpsys package ${PKG} | grep versionCode`)).toContain(
    `versionCode=${process.env['NEXT_CODE']}`,
  );
  expect(app.crashes()).toBe('');
});
