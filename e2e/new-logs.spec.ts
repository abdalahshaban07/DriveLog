import { expect, test, type Page } from '@playwright/test';
import { dismissWhatsNewIfOpen, ensureEnglishUi, ensureSampleCar } from './helpers';

/** What the newer forms save: a fill by its amount, gas, a workshop visit, and fines. */

type Row = Record<string, unknown> & { id: string };

const rows = (page: Page, store: string): Promise<Row[]> =>
  page.evaluate(
    (name) =>
      new Promise<Row[]>((resolve, reject) => {
        const open = indexedDB.open('drivelog');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const read = open.result.transaction(name).objectStore(name).getAll();
          read.onsuccess = () => {
            open.result.close();
            resolve(read.result as Row[]);
          };
        };
      }),
    store,
  );

/** The rows that were not there before. */
async function added(page: Page, store: string, before: Row[], count = 1): Promise<Row[]> {
  await expect.poll(async () => (await rows(page, store)).length).toBe(before.length + count);
  const old = new Set(before.map((r) => r.id));
  return (await rows(page, store)).filter((r) => !old.has(r.id));
}

const field = (page: Page, label: RegExp) => page.locator('main').getByLabel(label).first();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ensureSampleCar(page);
  await ensureEnglishUi(page);
});

for (const [name, mode] of [
  ['petrol', 0],
  ['natural gas', 1],
] as const) {
  test(`${name}: the amount paid is enough, and it is saved as it was typed`, async ({ page }) => {
    await page.goto('/fill-up');
    await dismissWhatsNewIfOpen(page);
    await page.locator('.log-mode__btn').nth(mode).click();
    const before = await rows(page, 'fillUps');
    await page.locator('app-numeric-field input').first().fill('300');
    if (mode === 1) {
      await field(page, /price per m/i).fill('10');
    }
    await field(page, /amount paid/i).fill('255');
    await page.locator('main button[type=submit]').click();
    const [fill] = await added(page, 'fillUps', before);
    expect(fill!['cost']).toBe(255);
    if (mode === 1) {
      expect(fill!['liters']).toBeCloseTo(25.5, 2);
    } else {
      expect(fill!['liters']).toBeGreaterThan(0);
    }
    expect(fill!['fuelGrade'] === 'cng').toBe(mode === 1);
  });
}

test('two parts of one visit are saved together and shown as one visit', async ({ page }) => {
  await page.goto('/maintenance?partId=sys-air-filter');
  await dismissWhatsNewIfOpen(page);
  const save = page.getByRole('button', { name: 'Save new service', exact: true });
  const before = await rows(page, 'maintenance');
  await page.locator('app-numeric-field').nth(1).locator('input').fill('400');
  await page.getByRole('button', { name: /another part/i }).click();
  await expect(save).toBeDisabled();
  const second = page.locator('.visit-part');
  await second.locator('app-select-field button').first().click();
  await expect(page.getByRole('option', { name: 'Air filter', exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: /cabin/i }).click();
  await second.locator('app-numeric-field input').first().fill('250');
  await expect(page.locator('.visit-total')).toContainText('650');
  // A half-written visit is still there after a reload.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator('.visit-total')).toContainText('650');
  await save.click();
  const saved = await added(page, 'maintenance', before, 2);
  expect(saved.map((r) => r['cost']).sort()).toEqual([250, 400]);
  expect(saved[0]!['visitId']).toBeTruthy();
  expect(saved[0]!['visitId']).toBe(saved[1]!['visitId']);
  expect(saved.every((r) => r['dueKm'])).toBe(true);
  await page.goto('/history/maintenance');
  await expect(page.locator('.history-ledger__row').filter({ hasText: '2 parts' })).toHaveCount(2);
});

test('a fine is spending only after it is paid', async ({ page }) => {
  await page.goto('/more');
  await dismissWhatsNewIfOpen(page);
  await page.locator('a[href="/fines"]').click();
  await expect(page.locator('a[href="https://ppo.gov.eg/"]')).toHaveAttribute('target', '_blank');
  await page.getByRole('button', { name: 'I looked today' }).click();
  await expect(page.getByText(/Last looked up/)).toBeVisible();
  const before = await rows(page, 'otherExpenses');
  await page.getByRole('button', { name: 'Add a fine' }).click();
  await field(page, /amount/i).fill('350');
  await page.getByRole('button', { name: 'Save the fine' }).click();
  const [fine] = await added(page, 'otherExpenses', before);
  expect(fine).toMatchObject({ amount: 350, fine: 'unpaid' });
  const listed = page.locator('.record-row').filter({ hasText: 'Traffic fine' });
  await page.goto('/other-expenses');
  await expect(page.locator('app-other-expenses')).toBeVisible();
  await expect(listed).toHaveCount(0);
  await page.goto('/fines');
  await page.getByRole('button', { name: 'Paid', exact: true }).click();
  await expect(page.getByText(/Paid on/)).toBeVisible();
  await page.goto('/other-expenses');
  await expect(listed).toHaveCount(1);
});

test('the next opening starts with the real odometer, and a tap skips it', async ({ page }) => {
  await page.goto('/');
  const glance = () => page.evaluate(() => localStorage.getItem('drivelog.glance'));
  const km = String((await rows(page, 'car'))[0]!['currentOdometer']);
  await expect.poll(glance).toContain(`"km":${km}`);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('#splash')).toBeVisible();
  // Heard only once the app behind it is ready, so it is tapped until it goes.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const splash = document.getElementById('splash');
        splash?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        return !splash || splash.classList.contains('done');
      }),
    )
    .toBe(true);
});

test('stations that arrive late do not push away the field being typed in', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 30.0444, longitude: 31.2357 });
  let arrive = (): void => {};
  const wait = new Promise<void>((done) => (arrive = done));
  await page.route(/stations.*\.json/, async (route) => {
    await wait;
    await route.continue();
  });
  await page.goto('/fill-up');
  await dismissWhatsNewIfOpen(page);
  await page.locator('.fill-more > summary').click();
  const note = field(page, /^note/i);
  await note.click();
  // The keyboard leaves half the screen, with the field at its edge.
  await page.setViewportSize({ width: 390, height: 480 });
  await note.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight + 20));
  arrive();
  await expect(page.locator('.station-chip').first()).toBeAttached();
  await expect(note).toBeFocused();
  await expect
    .poll(() =>
      note.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      }),
    )
    .toBe(true);
});
