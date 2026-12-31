import { expect, PKG, test, wait } from './app';

/** The home screen widget: Android offers it, it prints what the app says, and its button works. */

const HOST = 'https://localhost';
const providers = `dumpsys appwidget | grep -A6 '${PKG}/' || true`;

test('the widget is added from Settings, and its button logs a fill-up', async ({ app }) => {
  const page = await app.launch();
  expect(app.sh(providers)).toContain('CarWidget');
  await page.goto(`${HOST}/settings/phone`);
  // Also for someone who keeps the reminders off, as here.
  await expect(page.locator('app-reminder-settings')).toHaveCount(0);
  await expect(page.locator('#season-icon')).toBeAttached({ timeout: 60_000 });
  await page.locator('#add-widget').scrollIntoViewIfNeeded({ timeout: 60_000 });
  await page.locator('#add-widget').click({ noWaitAfter: true });
  await wait(4000);
  app.shot('18-widget-question');
  // Android's own question. Its button has no fixed place, so it is found by its text.
  const tapText = (text: RegExp): boolean => {
    const ui = app.sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml || true');
    const node = ui.split('<node').find((n) => text.test(n));
    const box = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)?.slice(1).map(Number);
    if (!box) {
      return false;
    }
    app.sh(`input tap ${Math.round((box[0]! + box[2]!) / 2)} ${Math.round((box[1]! + box[3]!) / 2)}`);
    return true;
  };
  expect(tapText(/text="Add (automatically|to home screen)"/i), 'the button of the question').toBe(true);
  await wait(3000);
  app.sh('input keyevent KEYCODE_HOME');
  await wait(3000);
  app.shot('19-widget');
  expect(tapText(/resource-id="[^"]*:id\/widget_add"/), 'the widget is on the home screen').toBe(true);
  await expect.poll(() => app.inFront(), { timeout: 60_000 }).toContain(PKG);
  const opened = await app.attach();
  await expect.poll(() => new URL(opened.url()).pathname, { timeout: 60_000 }).toBe('/fill-up');
});
