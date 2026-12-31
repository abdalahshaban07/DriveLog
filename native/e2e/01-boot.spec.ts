import { expect, PKG, test, wait } from './app';

// Once more when it fails: Android's web engine sometimes crashes in its own code while the emulator
// draws the 3D tour without a graphics card. Such a run is reported as flaky, not as passed.
test.describe.configure({ mode: 'serial', retries: 1 });

test('a fresh install opens on the app, not on an error page', async ({ app }) => {
  app.uninstall();
  app.install(process.env['APK'] ?? '');
  app.start();
  // Shortly after its own start Android sets the system colours and opens every screen again.
  await wait(10_000);
  const page = await app.attach();
  await expect(page.locator('app-root')).not.toBeEmpty({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).not.toContain('webview-update');
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 60_000 });
  // The tour comes first, and Back from setup returns to it instead of leaving the app.
  await expect.poll(() => new URL(page.url()).pathname).toBe('/welcome');
  await expect(page.locator('.view--on, .printer')).toBeVisible({ timeout: 60_000 });
  console.log(`the tour is drawn in 3D: ${await page.locator('.view--on').isVisible()}`);
  await wait(5000);
  app.shot('01-first-open');
  // The tour is heavy on the emulator: wait for the step itself, not for the click to settle.
  await page.locator('.more').click({ noWaitAfter: true });
  await expect(page.locator('.step--on h2')).toBeVisible({ timeout: 60_000 });
  await wait(3000);
  app.shot('01-tour-pump');
  expect(app.pixels([[4, 4], [4, -4]]), "Android's bars continue the tour").toEqual([
    '#1c1a17',
    '#1c1a17',
  ]);
  await page.locator('a.second').click();
  await expect(page.locator('#restore-file')).toBeAttached();
  app.sh('input keyevent KEYCODE_BACK');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/welcome');
  expect(app.inFront()).toContain(PKG);
  // No service worker inside the app: it would serve old files after an update.
  expect(
    await page.evaluate(
      async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    ),
  ).toBe(0);
});

test('the sample car opens the home screen', async ({ app }) => {
  if (test.info().retry) {
    app.forgetCrashes();
    app.forceStop();
    app.start();
    await wait(10_000);
  }
  // Most parts of scripts/emulator-part.sh leave out the test above.
  if (!app.sh(`pm list packages ${PKG}`).includes(PKG)) {
    app.install(process.env['APK'] ?? '');
    app.start();
    await wait(10_000);
  }
  const page = await app.open();
  await page.goto('https://localhost/setup');
  await app.settled();
  await app.pageChanges();
  await page.getByRole('button', { name: /sample car|تجريبية/i }).click();
  const started = Date.now();
  await expect(page.locator('nav.nav')).toBeVisible();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  console.log(`home is in the page after ${Date.now() - started} ms`);
  // The dark + button of the bottom bar, beside its sign, on the real screen and not only in the page.
  await expect
    .poll(() => parseInt(app.pixels([[248, -112]])[0]!.slice(1, 3), 16), { timeout: 60_000 })
    .toBeLessThan(0x50);
  console.log(`and on the screen after ${Date.now() - started} ms`);
  console.log(`page change: ${JSON.stringify(await app.pageChanges())}`);
  // Leaving closes the app on the first day of an occasion. Only 11-icon is about that.
  await app.native('Phone', 'seasonIcon', { on: false });
  await wait(3000);
  expect(app.inFront(), 'no question from Android on the first screen').toContain(PKG);
  app.shot('02-home');
});
