import { expect, PKG, test, wait, type App } from './app';

test.describe.configure({ mode: 'serial' });

const TEST_ID = 1;
const PRICE_ID = 4107;

test('turning reminders on tells about what is already due', async ({ app }) => {
  const page = await app.open();
  // The sample car's odometer reads 45540, so its oil is 40 km late.
  await app.change('maintenance', 'sample-maint-oil-2', { dueKm: 45500 });
  await page.goto('https://localhost/settings/reminders');
  await page.locator('[aria-labelledby="settings-reminders"]').check({ force: true });
  await app.tap(/^Allow$/);
  await expect(page.locator('app-reminder-settings')).toBeVisible();
  await expect.poll(() => app.shown().length, { timeout: 60_000 }).toBeGreaterThan(0);
  await page.locator('app-reminder-settings').scrollIntoViewIfNeeded();
  app.shot('06-reminder-settings');
  await app.shade('07-due-now');
  const channels = app.sh(`dumpsys notification | grep -o "mId='[a-z]*'" | sort -u`);
  for (const id of ['dues', 'odometer', 'prices', 'summary', 'backup', 'updates']) {
    expect(channels).toContain(`mId='${id}'`);
  }
});

test('Ramadan has an hour of its own, and it can be given back', async ({ app }) => {
  const page = await app.open();
  const hour = page.locator('app-reminder-settings app-select-field').nth(1);
  const saved = async () =>
    ((await app.rows('settings'))[0] as { reminderLimits?: { ramadanHour?: number } }).reminderLimits;
  const pick = async (option: number) => {
    await hour.getByRole('button').click();
    await page.getByRole('option').nth(option).click();
  };
  await pick(22);
  await expect.poll(async () => (await saved())?.ramadanHour).toBe(21);
  await hour.scrollIntoViewIfNeeded();
  app.shot('06-ramadan-hour');
  await pick(0);
  await expect.poll(async () => (await saved())?.ramadanHour).toBeUndefined();
});

test('the test reminder arrives with the app closed', async ({ app }) => {
  const page = await app.open();
  await page.locator('#try-reminder').click();
  await expect(page.locator('app-reminder-settings [role="status"]')).toBeVisible();
  await app.leaveAndKill();
  expect(app.pid()).toBe(0);
  await expect.poll(() => app.shown(), { timeout: 90_000 }).toContain(TEST_ID);
});

test('a planned reminder arrives closed and offline, and a tap opens its page', async ({ app }) => {
  await app.launch();
  // The app plans again on every start. Changing the plan before that would not last.
  await wait(8000);
  await app.native('LocalNotifications', 'removeAllDeliveredNotifications');
  const pending = await waiting(app);
  const ask = pending.find((n) => n.extra?.url === '/settings#odometer');
  expect(ask, JSON.stringify(pending)).toBeTruthy();
  // Only this one, so Android does not fold it into a group before the tap.
  await app.native('LocalNotifications', 'cancel', {
    notifications: pending.filter((n) => n.id !== ask!.id).map(({ id }) => ({ id })),
  });
  // A notice about today can land late on a slow emulator.
  await expect
    .poll(
      async () => {
        await app.native('LocalNotifications', 'removeAllDeliveredNotifications');
        await wait(4000);
        return app.shown();
      },
      { timeout: 60_000 },
    )
    .toEqual([]);
  await app.leaveAndKill();
  expect(app.pid()).toBe(0);
  app.sh('cmd connectivity airplane-mode enable');
  try {
    await app.clockTo(Date.parse(ask!.schedule!.at) + 60_000);
    await expect.poll(() => app.shown(), { timeout: 90_000 }).toContain(ask!.id);
    await app.shade('08-odometer-ask', ask!.title);
    const page = await app.attach();
    await expect(page.locator('#odometer input')).toBeFocused({ timeout: 60_000 });
    app.shot('09-odometer-ask-open');
  } finally {
    app.sh('cmd connectivity airplane-mode disable');
    await app.clockTo(Date.now());
  }
});

test('the daily price check speaks up when a price changed', async ({ app }) => {
  test.setTimeout(300_000);
  const url = 'https://raw.githubusercontent.com/abdalahshaban07/DriveLog/main/fuel-eg.json';
  const start = await app.launch();
  await wait(3000);
  // The test before this one had the phone offline.
  await expect
    .poll(
      () =>
        start.evaluate(
          (u) =>
            fetch(u).then(
              (r) => r.ok,
              () => false,
            ),
          url,
        ),
      { timeout: 90_000 },
    )
    .toBe(true);
  const saved = (): string =>
    app.sh(`su 0 cat /data/data/${PKG}/shared_prefs/price-watch.xml`).replaceAll('&quot;', '"');
  // The app hands over its own prices whenever they arrive, also right after this.
  await expect(async () => {
    await app.open();
    await app.native('Phone', 'watchPrices', {
      enabled: true,
      urls: [url],
      country: 'EG',
      currency: 'EGP',
      locale: 'ar-EG-u-nu-arab',
      title: 'أسعار الوقود اتغيّرت',
      line: '{grade} بقى {to} (كان {from})',
      grades: { gasoline92: 'بنزين ٩٢', diesel: 'سولار' },
      prices: { gasoline92: 1.5, diesel: 1.25 },
    });
    expect(app.sh(`dumpsys jobscheduler ${PKG}`)).toContain('PriceJob');
    await app.leaveAndKill();
    const config = saved();
    const kept = config.includes('"gasoline92":1.5');
    console.log(kept ? 'the test prices are in place' : `the app wrote its own prices: ${config}`);
    expect(kept).toBe(true);
  }).toPass({ timeout: 120_000 });
  app.sh(`cmd jobscheduler run -f ${PKG} ${PRICE_ID}`);
  await expect.poll(() => app.shown(), { timeout: 60_000 }).toContain(PRICE_ID);
  await app.shade('10-price');
  const page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
});

interface Waiting {
  id: number;
  title: string;
  schedule?: { at: string };
  extra?: { url?: string };
}

async function waiting(app: App): Promise<Waiting[]> {
  let list: Waiting[] = [];
  await expect
    .poll(
      async () => {
        list = (await app.native<{ notifications: Waiting[] }>('LocalNotifications', 'getPending'))
          .notifications;
        return list.length;
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);
  return list;
}
