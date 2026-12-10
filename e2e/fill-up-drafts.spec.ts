import { test, expect } from '@playwright/test';
import { ensureSampleCar, ensureEnglishUi, dismissWhatsNewIfOpen } from './helpers';

test('fill-up autos defaults do not draft, but user edits draft and restore', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.route('**/api/fuel/prices', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: { EG: { country_code: 'EG', country_name: 'Egypt', local_currency: 'EGP', prices: { gasoline_92: 8.75, gasoline_95: 12, solar: 10.5 } } } }),
    }),
  );
  await ensureSampleCar(page);
  await ensureEnglishUi(page);
  await dismissWhatsNewIfOpen(page);
  await page.goto('/fill-up');
  await expect(page.getByRole('heading', { name: 'Fill-up', exact: true })).toBeVisible();
  await expect(page.locator('.fuel-block')).not.toContainText('Loading');
  await expect(page.locator('app-fuel-grade-selector')).toContainText('92');
  await expect(page.locator('app-fuel-grade-selector')).toContainText('8.75');
  await expect(page.getByText('Draft restored on this device. It is not a saved transaction yet.', { exact: true })).toHaveCount(0);
  const initialDraft = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('drivelog:draft:v1:fill:') && !key.endsWith(':baseline')),
  );
  expect(initialDraft).toEqual([]);

  await page.locator('app-numeric-field').nth(1).locator('input').fill('20');
  const draftKey = await page.evaluate(() =>
    Object.keys(localStorage).find((key) => key.startsWith('drivelog:draft:v1:fill:') && !key.endsWith(':baseline')) ?? null,
  );
  expect(draftKey).not.toBeNull();
  const value = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), draftKey!);
  expect(value.liters).toBe('20');
  await page.reload();
  await expect(page.getByText('Draft restored on this device. It is not a saved transaction yet.', { exact: true })).toBeVisible();
  await expect(page.locator('app-numeric-field').nth(1).locator('input')).toHaveValue('20');
  await page.getByRole('textbox', { name: 'Liters', exact: true }).fill('');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey!)).toBeNull();
});
