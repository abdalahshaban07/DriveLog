import { expect, PKG, test, wait } from './app';

test.describe.configure({ mode: 'serial' });

test('a fresh install opens on the app, not on an error page', async ({ app }) => {
  app.uninstall();
  app.install(process.env['APK'] ?? '');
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

test('the sample car opens the home screen', async ({ app }) => {
  const page = await app.open();
  await page.goto('https://localhost/setup');
  await page.getByRole('button', { name: /sample car|تجريبية/i }).click();
  await expect(page.locator('nav.nav')).toBeVisible();
  await wait(4000);
  expect(app.inFront(), 'no question from Android on the first screen').toContain(PKG);
  app.shot('02-home');
});
