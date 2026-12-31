import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { type App, expect, PKG, test, wait } from './app';

test.describe.configure({ mode: 'serial' });

/** The workflow makes these two: pages that work, then pages whose main script fails. */
const GOOD = 1002;
const BROKEN = 1003;
const UPDATE_JOB = 4110;

type Files = Record<string, Buffer | string>;
let served: Files = {};
let server: Server;
/** Most of a minute for one file, to see the download at work. */
let slowly = false;

const made = (kind: 'good' | 'broken', name: string): Buffer =>
  readFileSync(join('apk/updates', kind, name));
const pages = (app: App): Promise<{ build: number; ready: number }> => app.native('Phone', 'pages');
const look = (app: App): Promise<{ build: number; ready: number }> =>
  app.native('Phone', 'lookForPages');
/** Which pages are on the screen: null for the ones inside the APK. */
const mark = async (app: App): Promise<string | null> =>
  (await app.open()).evaluate(
    () => document.querySelector('meta[name="update-test"]')?.getAttribute('content') ?? null,
  );

async function trickle(res: ServerResponse, file: Buffer): Promise<void> {
  const step = Math.ceil(file.length / 100);
  for (let at = 0; at < file.length && !res.destroyed; at += step) {
    res.write(file.subarray(at, at + step));
    await wait(450);
  }
  res.end();
}

test.beforeAll(async () => {
  expect(existsSync('apk/updates/good/web.json')).toBe(true);
  server = createServer((req, res) => {
    const file = served[(req.url ?? '').slice(1)];
    res.writeHead(file === undefined ? 404 : 200);
    if (slowly && Buffer.isBuffer(file) && req.url?.endsWith('.zip')) {
      void trickle(res, file);
    } else {
      res.end(file);
    }
  });
  await new Promise<void>((done) => server.listen(8123, '127.0.0.1', done));
  execFileSync('adb', ['reverse', 'tcp:8123', 'tcp:8123']);
});

test.afterAll(() => {
  server.close();
});

test('nothing published is no trouble', async ({ app }) => {
  served = {};
  await app.launch();
  expect(await look(app)).toEqual({ build: 1000, ready: 0 });
});

test('pages that someone else changed are refused', async ({ app }) => {
  const file = JSON.parse(made('good', 'web.json').toString()) as {
    note: string;
    signature: string;
  };
  const zip = made('good', `web-${GOOD}.zip`);
  // A higher number under the old signature.
  served = {
    'web.json': JSON.stringify({ ...file, note: file.note.replace(String(GOOD), '1009') }),
    'web-1009.zip': zip,
  };
  expect(await look(app)).toEqual({ build: 1000, ready: 0 });
  // The right note with another file.
  const other = Buffer.from(zip);
  other[other.length - 1]! ^= 1;
  served = { 'web.json': JSON.stringify(file), [`web-${GOOD}.zip`]: other };
  expect(await look(app)).toEqual({ build: 1000, ready: 0 });
});

test('an update shows itself coming in, and starts the next time with the same records', async ({
  app,
}) => {
  test.setTimeout(240_000);
  const before = await app.rows('fillUps');
  expect(before.length).toBeGreaterThan(0);
  // A look that failed earlier (this server starts late) waits to be repeated. With the app closed
  // it would bring the update before the start below, which would then open it at once.
  const waits = app.sh(`dumpsys jobscheduler ${PKG}`).includes(`/${UPDATE_JOB}: `);
  console.log(waits ? 'an earlier look was waiting' : 'no earlier look was waiting');
  app.sh(`cmd jobscheduler cancel ${PKG} ${UPDATE_JOB} || true`);
  await app.leaveAndKill();
  expect(app.pid()).toBe(0);
  served = {
    'web.json': made('good', 'web.json'),
    [`web-${GOOD}.zip`]: made('good', `web-${GOOD}.zip`),
  };
  slowly = true;
  // A quarter of an hour has to pass between two looks, so forget the ones above. The app writes this file too.
  const notes = `/data/data/${PKG}/shared_prefs/web-update.xml`;
  app.sh(`su 0 sed -i /looked/d ${notes}`);
  expect(app.sh(`su 0 cat ${notes}`)).not.toContain('looked');
  let page = await app.launch();
  await app.settled();
  await expect(page.locator('.strip [role=progressbar]')).toBeVisible({ timeout: 60_000 });
  app.shot('10-update-coming');
  await expect(page.locator('.strip--ready')).toBeVisible({ timeout: 90_000 });
  await wait(1500);
  app.shot('10-update-ready');
  slowly = false;
  expect((await pages(app)).ready).toBe(GOOD);
  expect(await mark(app), 'nothing changes under the user').toBeNull();
  await page.locator('.strip__later').click();
  await expect(page.locator('.strip')).toHaveCount(0);

  await app.leaveAndKill();
  page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  expect(await mark(app)).toBe(String(GOOD));
  expect(await pages(app)).toEqual({ build: GOOD, ready: 0 });
  expect(await app.rows('fillUps')).toEqual(before);
  await expect
    .poll(() => app.sh(`su 0 cat /data/data/${PKG}/shared_prefs/web-update.xml`))
    .toContain('name="proven" value="true"');
  await wait(1500);
  app.shot('10-updated');
});

test('an update that does not start is given up', async ({ app }) => {
  test.setTimeout(240_000);
  served = {
    'web.json': made('broken', 'web.json'),
    [`web-${BROKEN}.zip`]: made('broken', `web-${BROKEN}.zip`),
  };
  expect(await look(app)).toEqual({ build: GOOD, ready: BROKEN });
  // Its button opens it at once.
  const page = await app.open();
  await page.reload();
  await page.locator('.strip__go').click({ timeout: 60_000, noWaitAfter: true });
  const seen = (): Promise<string | null> => mark(app).catch(() => 'loading');
  await expect.poll(seen, { timeout: 30_000 }).toBe(String(BROKEN));
  // Back by itself, with the app left open all the time.
  await expect.poll(seen, { timeout: 150_000, intervals: [2000] }).toBe(String(GOOD));
  await expect((await app.open()).locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  expect(await look(app), 'and it is not downloaded again').toEqual({ build: GOOD, ready: 0 });
  expect(app.crashes()).toBe('');
});
