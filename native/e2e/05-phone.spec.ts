import type { Page } from '@playwright/test';
import { expect, PKG, test, wait, type App } from './app';

/** What a phone adds around the page: Back, bars, shortcuts, location, other apps. */

const HOST = 'https://localhost';
const CAIRO = { lat: 30.0566, lon: 31.3301 };

const path = (page: Page): string => new URL(page.url()).pathname;
const back = async (app: App): Promise<void> => {
  app.sh('input keyevent KEYCODE_BACK');
  await wait(800);
};

test('Back closes what is on top, then goes back, then leaves the app', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/`);
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  await page.locator('nav.nav a[href="/more"]').click();
  await expect.poll(() => path(page)).toBe('/more');
  await page.locator('.nav__add').click();
  await expect(page.locator('app-add-sheet dialog')).toBeVisible();
  await back(app);
  await expect(page.locator('app-add-sheet dialog')).toBeHidden();
  expect(path(page)).toBe('/more');
  await back(app);
  await expect.poll(() => path(page)).toBe('/');
  await back(app);
  await expect.poll(() => app.inFront()).not.toContain(PKG);
  expect(app.pid()).toBeGreaterThan(0);
});

test('Back on a page that opened first goes home instead of closing', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/settings`);
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  await back(app);
  await expect.poll(() => path(page)).toBe('/');
  expect(app.inFront()).toContain(PKG);
});

test('the app starts again after every reload', async ({ app }) => {
  test.setTimeout(400_000);
  const page = await app.open();
  // 25 times in all: two parts of scripts/emulator-part.sh share them.
  for (let i = 1; i <= Number(process.env['RELOADS'] ?? 25); i++) {
    await page.reload();
    await expect(page.locator('nav.nav'), `reload ${i}`).toBeVisible();
  }
});

test('moving between pages does not hold the screen', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/`);
  await app.settled();
  await app.pageChanges();
  for (const href of ['/fuel', '/maintenance', '/more', '/', '/fuel']) {
    await page.locator(`nav.nav a[href="${href}"]`).click();
    await expect.poll(() => path(page)).toBe(href);
    await wait(3000);
  }
  const changes = await app.pageChanges();
  console.log(`page changes: ${JSON.stringify(changes)}`);
  // The browser gives up after four seconds. Without a graphics card its own picture of the old
  // page can take that long, so this is only about what the app does.
  expect(changes).toHaveLength(5);
  for (const change of changes) {
    expect(change['app'], JSON.stringify(changes)).toBeLessThan(2000);
  }
});

test("Android's bars continue the page in light and dark", async ({ app }) => {
  const page = await app.launch();
  const seen = new Set<string>();
  try {
    for (const mode of ['no', 'yes'] as const) {
      app.sh(`cmd uimode night ${mode}`);
      await expect
        .poll(() => app.native<{ on: boolean }>('Phone', 'nightMode'), { message: 'Android switched' })
        .toEqual({ on: mode === 'yes' });
      await wait(2500);
      const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const hex = `#${color
        .match(/\d+/g)!
        .slice(0, 3)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')}`;
      app.shot(`11-bars-night-${mode}`);
      seen.add(hex);
      expect(app.pixels([[4, 4], [4, -4]]), `page is ${hex}`).toEqual([hex, hex]);
    }
    expect([...seen], 'the page follows dark mode').toHaveLength(2);
  } finally {
    app.sh('cmd uimode night no');
  }
});

test('the icon has three shortcuts, and one opens its page from closed', async ({ app }) => {
  await app.launch();
  await expect
    .poll(() => app.sh(`dumpsys shortcut | grep -A400 'Package: ${PKG}' || true`), {
      timeout: 60_000,
    })
    .toContain('id=/around');
  const list = app.sh(`dumpsys shortcut | grep -A400 'Package: ${PKG}'`);
  expect(list).toContain('id=/fill-up');
  expect(list).toContain('id=/maintenance');
  await app.leaveAndKill();
  app.sh(
    `am start -a android.intent.action.VIEW -d https://localhost -n ${PKG}/.MainActivity --es shortcutId /maintenance`,
  );
  const page = await app.attach();
  await expect.poll(() => path(page), { timeout: 60_000 }).toBe('/maintenance');
  await page.locator('.maint-list').waitFor();
  app.shot('12-shortcut');
});

test('stations nearby work with the phone location and without internet', async ({ app }) => {
  app.sh(`pm grant ${PKG} android.permission.ACCESS_FINE_LOCATION`);
  app.sh(`pm grant ${PKG} android.permission.ACCESS_COARSE_LOCATION`);
  app.sh('cmd connectivity airplane-mode enable');
  try {
    const page = await app.launch();
    app.location(CAIRO);
    await page.goto(`${HOST}/around`);
    const locate = page.locator('.around-card').first();
    const again = setInterval(() => app.location(CAIRO), 2000);
    await expect(locate).toBeVisible({ timeout: 60_000 }).finally(() => clearInterval(again));
    await wait(4000);
    await expect(locate).toBeVisible();
    app.shot('13-around');
  } finally {
    app.sh('cmd connectivity airplane-mode disable');
  }
});

test('directions open outside the app, and Back returns to it', async ({ app }) => {
  const page = await app.open();
  await page.evaluate(() => ((globalThis as { sameVisit?: boolean }).sameVisit = true));
  await page.locator('.around-card__go').first().click({ noWaitAfter: true });
  await expect.poll(() => app.inFront(), { timeout: 60_000 }).not.toContain(PKG);
  await wait(3000);
  app.shot('14-directions');
  await app.launch();
  // Asked in the page: Playwright still waits for the maps address to load in it.
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('.around-card').length))
    .toBeGreaterThan(0);
  // The page waited behind the map. It did not start again.
  expect(await page.evaluate(() => (globalThis as { sameVisit?: boolean }).sameVisit)).toBe(true);
});

test('email opens the mail app when there is one', async ({ app }) => {
  const mail = app.sh(
    'cmd package query-activities --brief -a android.intent.action.VIEW -d mailto:a@example.com || true',
  );
  test.skip(!/\w+\/\S+/.test(mail), 'this emulator has no mail app');
  const page = await app.open();
  await page.goto(`${HOST}/contact`);
  await page.locator('app-primary-button button').last().click({ noWaitAfter: true });
  await expect.poll(() => app.inFront(), { timeout: 60_000 }).not.toContain(PKG);
  await wait(3000);
  app.shot('15-email');
  // Ended, not only left: a mail app that is still starting would come up over the next test.
  const mailApp = app.inFront().split('/')[0]!;
  if (mailApp !== PKG) app.sh(`am force-stop ${mailApp}`);
  await app.launch();
});

test('copying puts the text on the phone clipboard', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/`);
  await page.locator('nav.nav').waitFor();
  expect(
    await page.evaluate(() =>
      navigator.clipboard.writeText('DriveLog').then(
        () => 'copied',
        (e: unknown) => String(e),
      ),
    ),
  ).toBe('copied');
});

test('the keyboard does not cover the field being typed in', async ({ app }) => {
  const page = await app.launch();
  await page.goto(`${HOST}/fill-up`);
  await app.settled();
  await page.locator('.fill-more > summary').click();
  const field = page.locator('main input:not([type=file]):not([type=checkbox]):visible').last();
  // Clear of the bar and the save button, which a finger would hit instead.
  await field.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const full = await page.evaluate(() => innerHeight);
  const box = (await field.boundingBox())!;
  const scale = await page.evaluate(() => devicePixelRatio);
  const top = await page.evaluate(() => (screen.height - innerHeight) / 2);
  // A real finger: a click from the page's side does not open the keyboard.
  app.sh(
    `input tap ${Math.round((box.x + box.width / 2) * scale)} ${Math.round((box.y + box.height / 2 + top) * scale)}`,
  );
  await wait(2500);
  app.shot('16-keyboard');
  expect(app.sh('dumpsys input_method | grep -o "mInputShown=[a-z]*" | head -1')).toContain('true');
  expect(await page.evaluate(() => document.activeElement!.tagName)).toBe('INPUT');
  // The page moves up while the keyboard opens, and a slow emulator is still at it here.
  await expect
    .poll(() =>
      page.evaluate((before) => {
        const { height } = visualViewport!;
        const { bottom } = document.activeElement!.getBoundingClientRect();
        return height < before && bottom <= height + 1;
      }, full),
    )
    .toBe(true);
  await back(app);
});

test('pages fit the screen with large text', async ({ app }) => {
  app.sh('settings put system font_scale 1.3');
  try {
    await wait(3000);
    app.forceStop();
    const page = await app.launch();
    for (const [i, url] of ['/', '/fill-up', '/fuel', '/maintenance', '/settings'].entries()) {
      await page.goto(HOST + url);
      await page.locator('nav.nav').waitFor({ timeout: 60_000 });
      await app.settled();
      app.shot(`17-large-text-${i}`);
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(wide, url).toBeLessThanOrEqual(0);
    }
  } finally {
    app.sh('settings put system font_scale 1.0');
    await wait(3000);
    app.forceStop();
  }
});
