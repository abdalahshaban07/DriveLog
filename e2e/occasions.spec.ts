import { test, expect, type Page } from '@playwright/test';
import { dismissWhatsNewIfOpen, ensureSampleCar } from './helpers';

type Row = Record<string, unknown> & { id: string };

/** Puts rows into the app's own records. A settings row is merged into the saved one. */
async function put(page: Page, store: string, ...rows: Row[]): Promise<void> {
  await page.evaluate(
    ([name, list]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('drivelog');
        req.onsuccess = () => {
          const tx = req.result.transaction(name, 'readwrite');
          const table = tx.objectStore(name);
          for (const row of list) {
            table.get(row.id).onsuccess = (e) =>
              table.put({ ...((e.target as IDBRequest).result ?? {}), ...row });
          }
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    [store, rows] as const,
  );
}

/** The sample car as if it were the user's own, in English, on this day. */
async function ownCarOn(page: Page, day: string): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(`${day}T10:00:00`));
  await ensureSampleCar(page);
  await put(page, 'settings', { id: 'settings', sampleMode: false, language: 'en' });
}

const spend = (id: string, date: string, amount: number): Row => ({
  id,
  carId: 'sample-car',
  label: 'Paint',
  date,
  amount,
  currency: 'EGP',
  createdAt: `${date}T10:00:00.000Z`,
  updatedAt: `${date}T10:00:00.000Z`,
});

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 20_000 });
  await dismissWhatsNewIfOpen(page);
}

/** A new opening of the app, stopped while its start screen shows. */
async function reopen(page: Page): Promise<void> {
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/', { waitUntil: 'commit' });
}

/** Turns one part off by its own switch. */
async function turnOff(page: Page, part: string): Promise<void> {
  await open(page, '/settings/occasions');
  const toggle = page.locator(`#occasion-${part}`);
  await expect(toggle).toBeChecked();
  await toggle.evaluate((el: HTMLInputElement) => el.click());
  await expect(toggle).not.toBeChecked();
}

test('January tells the car’s year, shares it, and stays put away', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: async (data: ShareData) => {
        (window as unknown as { shared: string }).shared = data.text ?? '';
      },
    });
  });
  await ownCarOn(page, '2027-01-03');
  await put(page, 'otherExpenses', spend('big', '2026-08-04', 90_000));
  await open(page, '/');
  const card = page.locator('#year-card');
  await expect(card.getByRole('heading', { name: 'Your car in 2026' })).toBeVisible();
  await expect(card).toContainText('August (EGP');
  await card.getByRole('button', { name: 'Share the year' }).click();
  const shared = () => page.evaluate(() => (window as unknown as { shared?: string }).shared);
  await expect.poll(shared).toContain('Your car in 2026\nSpent: EGP');
  await card.getByRole('button', { name: 'Hide' }).click();
  await expect(card).toHaveCount(0);
  await open(page, '/');
  await expect(page.locator('app-page-line').first()).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('a trip is held against what is due by km, and its fuel is worked out', async ({ page }) => {
  await ownCarOn(page, '2027-01-03');
  await open(page, '/pre-trip');
  const trip = page.locator('app-trip-check');
  await page.getByRole('tab', { name: 'Trip cost' }).click();
  await trip.getByLabel('How many km, there and back?').fill('10');
  await expect(trip).toContainText('No service comes due on this trip.');
  await trip.getByLabel('How many km, there and back?').fill('4000');
  await expect(trip).toContainText('Engine Oil');
  await expect(trip).toContainText(/Fuel: about [\d,]+ L, roughly EGP/);
  await turnOff(page, 'trip');
  await open(page, '/pre-trip');
  await expect(page.getByRole('heading', { name: 'Pre-trip check' })).toBeVisible();
  await expect(trip).toHaveCount(0);
});

test('Ramadan hangs a lantern on the start screen, unless it is turned off', async ({ page }) => {
  const moon = page.locator('#splash .moon');
  await ownCarOn(page, '2027-02-10');
  await reopen(page);
  await expect(moon).toBeVisible();
  await expect(page.locator('app-page-line').first()).toContainText('Ramadan kareem');
  await turnOff(page, 'splash');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('drivelog.glance')))
    .toContain('"plain":true');
  await reopen(page);
  await expect(page.locator('#splash .version')).toBeVisible();
  await expect(moon).toBeHidden();
});

test('no lantern on any other day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-03-09T10:00:00'));
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#splash .version')).toBeVisible();
  await expect(page.locator('#splash .moon')).toBeHidden();
});

test('May brings the summer list, and warns of what is due around Eid', async ({ page }) => {
  await ownCarOn(page, '2027-05-12');
  await put(page, 'maintenance', {
    id: 'due-near-eid',
    carId: 'sample-car',
    type: 'other',
    title: 'Air filter',
    odometer: 45_000,
    date: '2027-01-10',
    dueDate: '2027-05-18',
    createdAt: '2027-01-10T10:00:00.000Z',
    updatedAt: '2027-01-10T10:00:00.000Z',
  });
  await open(page, '/maintenance');
  const banner = page.locator('.maint-holiday');
  await expect(banner).toContainText('Eid al-Adha is around 16 May');
  await open(page, '/');
  const list = page.locator('#season-card');
  await expect(list.getByRole('heading', { name: 'Ready for summer' })).toBeVisible();
  await expect(list.getByRole('link')).toHaveCount(4);
  await list.getByRole('button', { name: 'Done' }).click();
  await expect(list).toHaveCount(0);
  await turnOff(page, 'feast');
  await open(page, '/maintenance');
  await expect(page.locator('app-section-tabs').first()).toBeVisible();
  await expect(banner.filter({ hasText: 'Eid al-Adha is around' })).toHaveCount(0);
});

test('Ramadan is a period of the reports, beside the one before it', async ({ page }) => {
  await ownCarOn(page, '2027-04-01');
  await put(
    page,
    'otherExpenses',
    spend('last', '2026-02-20', 1200),
    spend('this', '2027-02-20', 1500),
  );
  await open(page, '/');
  await page.getByRole('tab', { name: 'Reports' }).click();
  await page.getByRole('tab', { name: 'Ramadan' }).click();
  const hero = page.locator('.report-hero').first();
  await expect(hero).toContainText('Ramadan: about 8 February 2027 to 8 March 2027');
  await expect(hero).toContainText(/The Ramadan before it: EGP\s1,200/);
  // Six periods, and none leaves the screen or cuts its own name.
  const tabs = page.locator('.history-range__btn');
  await expect(tabs).toHaveCount(6);
  expect(
    await tabs.evaluateAll((all) =>
      all.every((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth;
      }),
    ),
  ).toBe(true);
  await turnOff(page, 'ranges');
  await open(page, '/');
  await page.getByRole('tab', { name: 'Reports' }).click();
  await expect(tabs).toHaveCount(4);
});

test('a yearly date comes back every year, and stays out of the car’s passport', async ({
  page,
}) => {
  await ownCarOn(page, '2027-01-03');
  await open(page, '/vault');
  await page.locator('.vault-open').click();
  await page.locator('.kind-chip').last().click();
  await page.locator('.vault-form').getByLabel('Label').fill('Back to school');
  await page.locator('#vault-yearly').check();
  await page.getByRole('button', { name: 'Save document' }).click();
  const cards = page.locator('.doc-card');
  await expect(cards.filter({ hasText: 'Back to school' })).toContainText('Every year');
  await expect(cards.filter({ hasText: 'Back to school' })).toContainText('Today');
  await put(page, 'vehicleDocuments', {
    id: 'yearly-old',
    carId: 'sample-car',
    kind: 'other',
    label: 'Wedding day',
    yearly: true,
    expiryDate: '2025-01-13',
    createdAt: '2025-01-01T10:00:00.000Z',
    updatedAt: '2025-01-01T10:00:00.000Z',
  });
  await open(page, '/vault');
  const card = cards.filter({ hasText: 'Wedding day' });
  await expect(card).toContainText('Every year');
  await expect(card).toContainText('13 January 2027');
  await expect(card).toContainText('10');
  await open(page, '/passport');
  await expect(page.locator('main h1').first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Wedding day');
});
