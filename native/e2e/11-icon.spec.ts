import { type App, expect, PKG, test, wait } from './app';

const ICON_JOB = 4108;

/** The activity behind the app's icon on the home screen. */
const icon = (app: App): string =>
  /\/\S*icon\.(\w+)/.exec(app.sh(`cmd package resolve-activity --brief ${PKG}`))?.[1] ?? '';

/** Android's own daily look at the date, right now. */
async function onDay(app: App, day: string): Promise<void> {
  await app.clockTo(Date.parse(`${day}T09:00:00Z`));
  app.sh(`cmd jobscheduler run -f ${PKG} ${ICON_JOB}`);
}

async function shootApps(app: App, name: string): Promise<void> {
  app.sh('input keyevent KEYCODE_HOME');
  await wait(1500);
  app.sh('input swipe 540 1900 540 400 200');
  await wait(2500);
  app.shot(name);
  app.sh('input keyevent KEYCODE_HOME');
}

test('the icon follows the occasions, and the app still opens from it', async ({ app }) => {
  test.setTimeout(420_000);
  await app.launch();
  await wait(2000);
  const shortcuts = (): number =>
    (app.sh(`dumpsys shortcut`).match(new RegExp(`ShortcutInfo \\{id=/\\S*`, 'g')) ?? []).length;
  await expect.poll(shortcuts).toBeGreaterThanOrEqual(3);
  await app.leaveAndKill();
  try {
    for (const [day, name] of [
      ['2027-11-10', 'normal'],
      ['2027-12-25', 'christmas'],
      ['2027-02-20', 'ramadan'],
      ['2027-03-10', 'fitr'],
      ['2027-05-03', 'spring'],
      ['2027-05-16', 'adha'],
      ['2027-08-14', 'mawlid'],
      ['2027-10-06', 'october'],
    ] as const) {
      await onDay(app, day);
      await expect.poll(() => icon(app), { timeout: 30_000, message: day }).toBe(name);
      await shootApps(app, `11-icon-${name}`);
    }
    expect(shortcuts(), 'the long-press menu stays').toBeGreaterThanOrEqual(3);
  } finally {
    await app.clockTo(Date.now());
  }
  // The way a tap on the icon opens it.
  app.sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  const page = await app.attach();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });

  // Not while the app is on the screen: Android would close it.
  await onDay(app, '2027-02-20');
  await wait(3000);
  expect(icon(app)).toBe('october');
  expect(app.inFront()).toContain(PKG);
  await app.clockTo(Date.now());

  await page.goto('https://localhost/settings');
  await app.settled();
  const { on } = await app.native<{ on: boolean }>('Phone', 'seasonIcon', { on: false });
  expect(on).toBe(false);
  await app.leaveAndKill();
  try {
    await onDay(app, '2027-02-20');
    await expect.poll(() => icon(app), { timeout: 30_000 }).toBe('normal');
  } finally {
    await app.clockTo(Date.now());
  }
  await app.launch();
  await app.native('Phone', 'seasonIcon', { on: true });
  expect(app.crashes()).toBe('');
});
