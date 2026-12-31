import { expect, PKG, test, wait, type App } from './app';

test.describe.configure({ mode: 'serial' });

const FOLDER = '/sdcard/Documents/DriveLog';
const STORES = ['car', 'fillUps', 'maintenance', 'partOverrides', 'expensePeriods'];

const backups = (app: App) =>
  app
    .sh(`ls ${FOLDER} 2>/dev/null || true`)
    .split('\n')
    .map((name) => name.trim())
    .filter(Boolean);

async function everything(app: App): Promise<Record<string, unknown>> {
  const all: Record<string, unknown> = {};
  for (const store of STORES) {
    all[store] = await app.rows(store);
  }
  return all;
}

let saved: Record<string, unknown> = {};
let file = '';

test('opening the app leaves a copy in Documents/DriveLog', async ({ app }) => {
  await app.open();
  await expect.poll(() => backups(app).length, { timeout: 30_000 }).toBeGreaterThan(0);
  saved = await everything(app);
  file = app.sh(`cat ${FOLDER}/${backups(app)[0]}`);
  expect((JSON.parse(file) as { fillUps: unknown[] }).fillUps.length).toBe(
    (saved['fillUps'] as unknown[]).length,
  );
});

test('damaged records are not hidden, and a restore brings them back', async ({ app }) => {
  app.forceStop();
  app.sh(`su 0 sh -c 'echo this-is-not-a-database > /data/data/${PKG}/databases/drivelog.db'`);
  const page = await app.launch();
  await expect(page.locator('#restore-file')).toBeAttached({ timeout: 60_000 });
  await expect(page.locator('.boot-error')).toBeVisible();
  app.shot('03-damaged');
  await page.locator('#restore-file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(file),
  });
  await expect(page.locator('.restore__done')).toBeVisible();
  expect(await everything(app)).toEqual(saved);
  expect(app.sh(`su 0 ls /data/data/${PKG}/databases`)).toContain('.unreadable-');
});

test('removing the app keeps the copy, and it restores on a fresh install', async ({ app }) => {
  app.uninstall();
  expect(backups(app).length).toBeGreaterThan(0);
  app.install(process.env['APK'] ?? '');
  const page = await app.launch();
  await page.locator('.dock a.second').click({ timeout: 60_000 });
  await expect(page.locator('#restore-file')).toBeAttached({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe('/setup');
  app.shot('04-restore-first');
  await page.locator('#restore-file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(file),
  });
  await expect(page.locator('.restore__done')).toBeVisible();
  app.shot('05-restored');
  // Android's question about notifications waits until this summary was read.
  await wait(2000);
  await expect(page.locator('.restore__done')).toBeVisible();
  expect(app.inFront()).toContain(PKG);
  await page.locator('app-restore-backup .cta').click();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 30_000 });
  await wait(2000);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await everything(app)).toEqual(saved);
  await app.native('Phone', 'seasonIcon', { on: false });
});

test('the fresh install still writes its own copy next to the old one', async ({ app }) => {
  const before = backups(app).length;
  app.forceStop();
  await app.launch();
  await expect.poll(() => backups(app).length, { timeout: 30_000 }).toBeGreaterThan(before);
});
