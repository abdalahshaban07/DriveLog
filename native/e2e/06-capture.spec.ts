import { execFileSync } from 'node:child_process';
import { basename, join } from 'node:path';
import { expect, PKG, test, wait, type App } from './app';

/** Voice, the camera, a receipt shared from another app, and the notice about a newer app. */

const HOST = 'https://localhost';
const RECEIPT = 'native/e2e/receipt.png';

/** The number behind "٣٢٫٥". */
const plain = (text: string): number =>
  Number(
    text
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace('٫', '.')
      .replace(/[^\d.]/g, ''),
  );

/** Puts the receipt in the phone's gallery and gives its address there. */
function toGallery(app: App): string {
  const file = '/sdcard/Pictures/receipt.png';
  execFileSync('adb', ['push', RECEIPT, file], { stdio: 'ignore', timeout: 60_000 });
  app.sh('content call --uri content://media --method scan_volume --arg external_primary');
  const images = 'content://media/external/images/media';
  const rows = app.sh(`content query --uri ${images} --projection _id:_display_name`);
  const id = /_id=(\d+), _display_name=receipt/.exec(rows)?.[1];
  if (!id) {
    throw new Error(`the receipt is not in the gallery: ${rows}`);
  }
  return `${images}/${id}`;
}

test('the receipt reader downloads once, from Settings', async ({ app }) => {
  const page = await app.launch();
  // The build packed them, so this does not wait for the live site.
  await page.route('**/DriveLog/ocr/*.gz', (route) =>
    route.fulfill({
      path: join('apk/ocr', basename(new URL(route.request().url()).pathname)),
      contentType: 'application/gzip',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  // On Wi-Fi the app has brought it by itself by now.
  await page.evaluate(() => caches.delete('drivelog-reader'));
  await page.goto(`${HOST}/settings/phone`);
  const row = page.locator('#receipt-reader');
  await row.locator('button').click({ timeout: 60_000 });
  await expect(row.locator('button')).toHaveCount(0, { timeout: 120_000 });
  await row.scrollIntoViewIfNeeded();
  app.shot('18-reader');
});

test('a receipt shared from the gallery is read without internet', async ({ app }) => {
  const photo = toGallery(app);
  await app.leaveAndKill();
  app.sh('cmd connectivity airplane-mode enable');
  try {
    app.sh(
      `am start -a android.intent.action.SEND -t image/png -d ${photo} --eu android.intent.extra.STREAM ${photo} --grant-read-uri-permission -n ${PKG}/.MainActivity`,
    );
    const page = await app.attach();
    await expect(page.locator('.shared-receipt__img')).toBeVisible({ timeout: 60_000 });
    app.shot('18-shared-receipt');
    // The copy that Android made for us is gone once the page has the photo.
    expect(app.sh(`su 0 ls /data/data/${PKG}/cache/shared_files || true`).trim()).toBe('');
    const started = Date.now();
    await page.locator('.scan-tile').first().click();
    await expect(page.locator('.ocr-review')).toBeVisible({ timeout: 120_000 });
    console.log(`receipt read in ${Date.now() - started} ms`);
    const values = await page
      .locator('.ocr-review input')
      .evaluateAll((list) => (list as HTMLInputElement[]).map((i) => i.value));
    expect(values.map(plain)).toEqual([32.5, 19.25, 625.63]);
    await page.locator('.ocr-review').scrollIntoViewIfNeeded();
    app.shot('19-receipt-read');
  } finally {
    app.sh('cmd connectivity airplane-mode disable');
  }
});

test('the same photo does not come back when the app is opened again', async ({ app }) => {
  await app.leaveAndKill();
  const page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  await wait(2000);
  await expect(page.locator('.shared-receipt__img')).toHaveCount(0);
});

test('the scan button opens the camera itself', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/fill-up`);
  const tile = page.locator('.scan-tile').first();
  // On a slow emulator the page can still be opening here.
  await tile.scrollIntoViewIfNeeded({ timeout: 60_000 });
  await tile.click({ noWaitAfter: true });
  await expect.poll(() => app.inFront(), { timeout: 60_000 }).toMatch(/camera/i);
  await wait(1500);
  app.shot('20-camera');
  app.sh('input keyevent KEYCODE_BACK');
  await wait(1000);
  await app.launch();
});

test('voice asks for the microphone and never gets stuck', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/fill-up`);
  await page.locator('nav.nav').waitFor({ timeout: 60_000 });
  const { available } = await app.native<{ available: boolean }>('Voice', 'available');
  if (!available) {
    // Like a browser without speech recognition: no button instead of a dead one.
    await expect(page.locator('.voice-mic')).toHaveCount(0);
    test.skip(true, 'this emulator has no speech service');
  }
  const mic = page.locator('.voice-mic');
  await expect(mic).toBeVisible();
  await mic.click();
  await app.tap(/^While using the app$/);
  await wait(1500);
  app.shot('21-voice');
  // Nobody speaks here. Listening has to end by itself with a reason.
  await expect(page.locator('.voice-error')).toBeVisible({ timeout: 60_000 });
  console.log(`voice ended with: ${await page.locator('.voice-error').innerText()}`);
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
});

test('a newer version is offered once, and stays on the About page', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/about`);
  await expect(page.locator('.about-card')).toContainText(/1000|١٠٠٠/);
  await wait(4000); // This page asks GitHub, and the answer would replace the one below.
  await page.evaluate(() =>
    localStorage.setItem(
      'drivelog.app.update',
      JSON.stringify({
        checkedAt: Date.now(),
        found: {
          version: '9.9',
          build: 999_999,
          url: 'https://github.com/abdalahshaban07/DriveLog/releases',
        },
      }),
    ),
  );
  await page.goto(`${HOST}/`);
  const sheet = page.locator('app-update-modal dialog');
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  // The notes of this version come first when they are new.
  if (!(await sheet.innerText()).includes('9.9')) {
    await sheet.locator('.update-sheet__actions button').first().click();
    await expect(sheet).toContainText('9.9');
  }
  app.shot('22-new-version');
  await sheet.locator('.update-sheet__later').click();
  await expect(sheet).toHaveCount(0);
  await page.goto(`${HOST}/`);
  await page.locator('nav.nav').waitFor();
  await wait(2000);
  await expect(sheet).toHaveCount(0);
});
