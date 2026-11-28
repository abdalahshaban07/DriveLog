import { test, expect, type Page } from '@playwright/test';
import { dismissWhatsNewIfOpen, ensureEnglishUi, ensureSampleCar } from './helpers';

const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

/** Leave sample mode with one real fill so the home install nudge may show. */
async function makeRealUser(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('drivelog');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['fillUps', 'settings'], 'readwrite');
        const d = new Date().toISOString().slice(0, 10);
        tx.objectStore('fillUps').put({
          id: 'real-f1',
          carId: 'sample-car',
          odometer: 44100,
          liters: 30,
          cost: 420,
          tankFull: true,
          fuelGrade: 'gasoline92',
          currency: 'EGP',
          date: d,
          createdAt: `${d}T10:00:00.000Z`,
          updatedAt: `${d}T10:00:00.000Z`,
        });
        const settings = tx.objectStore('settings');
        const get = settings.get('settings');
        get.onsuccess = () => {
          settings.put({
            ...get.result,
            sampleMode: false,
            checklistDismissed: true,
            installCardDismissed: undefined,
          });
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
}

async function openHome(page: Page): Promise<void> {
  await ensureSampleCar(page);
  await ensureEnglishUi(page);
  await makeRealUser(page);
  await page.goto('/');
  await dismissWhatsNewIfOpen(page);
}

test.describe('Install card', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.describe('iPhone Safari', () => {
    test.use({ userAgent: IOS_SAFARI });

    test('shows short Safari steps, mentions push, and stays dismissed', async ({ page }) => {
      await openHome(page);
      const card = page.locator('app-install-card .install-card');
      await expect(card).toBeVisible();
      await expect(card).toContainText('Share');
      await expect(card).toContainText('Add to Home Screen');
      await expect(card).toContainText('reminder push');
      const fits = await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      expect(fits, 'install card overflows').toBe(true);
      await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: '.qa/install-ios-en.png' });
      await card.getByRole('button', { name: 'Got it' }).click();
      await expect(card).toBeHidden();
      await page.reload();
      await dismissWhatsNewIfOpen(page);
      await expect(page.locator('app-install-card')).toHaveCount(0);
    });
  });

  test('Android/desktop: native prompt button when the browser offers it', async ({ page }) => {
    await openHome(page);
    await expect(page.locator('app-install-card')).toHaveCount(0);
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      (e as unknown as { prompt: () => Promise<void> }).prompt = () => {
        (window as unknown as { __prompted: boolean }).__prompted = true;
        return Promise.resolve();
      };
      window.dispatchEvent(e);
    });
    const card = page.locator('app-install-card .install-card');
    await expect(card).toBeVisible();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: '.qa/install-prompt-en.png' });
    await card.getByRole('button', { name: 'Install' }).click();
    expect(await page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true);
    await expect(card).toBeHidden();
  });
});
