import { expect, PKG, test } from './app';

test('a newer build installs on top and keeps the records', async ({ app }) => {
  await app.open();
  const before = await app.rows('fillUps');
  expect(before.length).toBeGreaterThan(0);
  app.install(process.env['APK_NEXT'] ?? '');
  const page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  expect(app.sh(`dumpsys package ${PKG} | grep versionCode`)).toContain(
    `versionCode=${process.env['NEXT_CODE']}`,
  );
  expect(await app.rows('fillUps')).toEqual(before);
  // A copy from before the new version touched anything.
  expect(app.sh('ls /sdcard/Documents/DriveLog')).toContain(
    `-before-${process.env['NEXT_CODE']}.json`,
  );
  expect(app.crashes()).toBe('');
});
