import { expect, test } from '@playwright/test';
import { dismissWhatsNewIfOpen, ensureEnglishUi, ensureSampleCar } from './helpers';

test('the settings are a short menu, and each part is a page of its own', async ({ page }) => {
  await ensureSampleCar(page);
  await ensureEnglishUi(page);
  await page.goto('/more');
  await dismissWhatsNewIfOpen(page);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();

  const occasions = page.locator('a[href="/settings/occasions"]');
  await expect(occasions).toContainText('On');
  await occasions.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Occasions');
  await page.locator('#occasion-line').evaluate((el: HTMLInputElement) => el.click());

  // Back is the menu, and it says how the part is set now.
  await page.locator('app-page-header button').first().click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(occasions).toContainText('6 of 7 on');
});

test('an odometer reminder opens the odometer, ready to type', async ({ page }) => {
  await ensureSampleCar(page);
  await page.goto('/settings#odometer');
  await expect(page).toHaveURL(/\/settings\/car#odometer$/);
  await dismissWhatsNewIfOpen(page);
  await expect(page.locator('#odometer input')).toBeVisible();
});
