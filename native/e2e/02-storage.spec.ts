import { expect, test } from './app';

test.describe.configure({ mode: 'serial' });

const put = (id: string) => ({
  kind: 'put',
  store: 'e2e',
  id,
  json: JSON.stringify({ id, note: "it's 'quoted' ٣٠ لتر" }),
  at: '2026-01-01T00:00:00.000Z',
});

test('records live in SQLite, not in the browser storage', async ({ app }) => {
  const page = await app.open();
  expect((await app.rows('car')).length).toBe(1);
  expect((await app.rows('fillUps')).length).toBeGreaterThan(0);
  const browserDbs = await page.evaluate(async () =>
    (await indexedDB.databases()).map((db) => db.name),
  );
  expect(browserDbs).not.toContain('drivelog');
});

test('a write that fails half way saves nothing', async ({ app }) => {
  await app.native('Records', 'write', { ops: [put('kept')] });
  await expect(
    app.native('Records', 'write', {
      ops: [{ kind: 'clear', store: 'e2e' }, put('half'), { kind: 'broken', store: 'e2e' }],
    }),
  ).rejects.toThrow();
  expect(await app.rows('e2e')).toEqual([{ id: 'kept', note: "it's 'quoted' ٣٠ لتر" }]);
  await app.native('Records', 'write', { ops: [{ kind: 'clear', store: 'e2e' }] });
  expect(await app.rows('e2e')).toEqual([]);
});

test('every record is still there after the app is killed by force', async ({ app }) => {
  const before = { car: await app.rows('car'), fills: await app.rows('fillUps') };
  app.forceStop();
  const page = await app.launch();
  await expect(page.locator('nav.nav')).toBeVisible({ timeout: 60_000 });
  expect({ car: await app.rows('car'), fills: await app.rows('fillUps') }).toEqual(before);
});
