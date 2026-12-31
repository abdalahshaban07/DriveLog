import { expect, PKG, test, wait } from './app';

// Last on purpose: a restart ends the connection to the page for good.
test('reminders survive a restart of the phone', async ({ app }) => {
  test.setTimeout(420_000);
  await app.launch();
  // Every start plans again: the old reminders go, then the new ones come.
  await wait(8000);
  let next: { id: number; schedule?: { at: string } } | undefined;
  await expect
    .poll(
      async () => {
        const { notifications } = await app.native<{
          notifications: { id: number; schedule?: { at: string } }[];
        }>('LocalNotifications', 'getPending');
        next = notifications
          .filter((n) => n.schedule?.at)
          .sort((a, b) => Date.parse(a.schedule!.at) - Date.parse(b.schedule!.at))[0];
        return next?.id;
      },
      { timeout: 30_000 },
    )
    .toBeTruthy();

  app.restart();
  // The app itself stays closed: Android wakes only its reminders.
  await expect
    .poll(() => app.sh(`dumpsys alarm | grep -c ${PKG} || true`).trim(), { timeout: 120_000 })
    .not.toBe('0');
  expect(app.shown()).not.toContain(next!.id);
  await app.clockTo(Date.parse(next!.schedule!.at) + 60_000);
  await expect.poll(() => app.shown(), { timeout: 90_000 }).toContain(next!.id);
  await app.clockTo(Date.now());
});
