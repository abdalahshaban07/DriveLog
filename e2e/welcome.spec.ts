import { expect, test } from '@playwright/test';
import { APP_VERSION } from '../src/app/core/config';
import { dismissWhatsNewIfOpen } from './helpers';

test.describe('Welcome page', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route('**ipapi.co/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"currency":"EGP"}' }),
    );
  });

  test('the start screen and the first page say which version this is', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#splash .version')).toHaveText(APP_VERSION);
    await expect(page.locator('.brand__version')).toBeVisible();
    await expect(page.locator('.brand__version')).toHaveText(APP_VERSION);
  });

  test('greets a new visitor and keeps the chosen language in setup', async ({ page }) => {
    await page.goto('/fuel');
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(page.locator('#splash')).toHaveCount(0);
    await expect(page.locator('nav.nav')).toHaveCount(0);

    await page.getByRole('button', { name: 'English' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Know what your car really costs',
    );
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    expect(fits, 'welcome page scrolls sideways').toBe(true);

    // Every step takes its turn, and the main button never leaves the screen.
    for (const title of ['At the pump', 'Before something wears out', 'No surprise renewals', 'Yours only']) {
      await page.getByRole('button', { name: 'See more' }).click();
      await expect(page.locator('.step--on')).toContainText(title);
      await expect(page.getByRole('link', { name: 'Add my car' })).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByRole('button', { name: 'See more' })).toHaveCount(0);

    await page.getByRole('link', { name: 'Add my car' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add your car');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  test('opens the sample car, and About leads back to the releases', async ({ page }) => {
    await page.goto('/welcome');
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('button', { name: /sample car/i }).click();
    await expect(page.locator('nav.nav')).toBeVisible();
    await dismissWhatsNewIfOpen(page);

    await page.goto('/about');
    await dismissWhatsNewIfOpen(page);
    await page.getByRole('link', { name: 'Releases' }).click();
    await expect(page.locator('#releases')).toBeInViewport();
    await expect(page.locator('#releases')).toContainText(`Version ${APP_VERSION}`);
    await expect(page.locator('#releases li').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open my car' })).toBeVisible();
  });
});
