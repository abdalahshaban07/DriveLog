import { test, expect, type Page } from '@playwright/test';
import { dismissWhatsNewIfOpen, ensureEnglishUi, ensureSampleCar, pickLanguage, watchConsole } from './helpers';

declare global {
  interface Window {
    __backupFiles?: Map<string, string>;
  }
}

/** Replace showDirectoryPicker (the DIRECTORY_PICKER seam) with an in-memory folder. */
async function stubPicker(page: Page, supported: boolean): Promise<void> {
  await page.addInitScript((ok) => {
    const w = window as unknown as Record<string, unknown>;
    if (!ok) {
      w.showDirectoryPicker = undefined;
      return;
    }
    w.showDirectoryPicker = async () => {
      const files = new Map<string, string>();
      (window as unknown as { __backupFiles: Map<string, string> }).__backupFiles = files;
      // Class instance: IDB clones own data (name/files); prototype methods stay in memory.
      class FakeDir {
        name = 'My Backups';
        files = files;
        async getFileHandle(name: string) {
          return {
            createWritable: async () => ({
              write: async (data: string) => {
                files.set(name, data);
              },
              close: async () => {},
            }),
            getFile: async () => ({
              size: new TextEncoder().encode(files.get(name) ?? '').byteLength,
            }),
          };
        }
        async removeEntry(name: string) {
          files.delete(name);
        }
        async *values() {
          for (const name of files.keys()) {
            yield { name };
          }
        }
        async queryPermission() {
          return 'granted';
        }
        async requestPermission() {
          return 'granted';
        }
      }
      return new FakeDir();
    };
  }, supported);
}

async function openSettings(page: Page): Promise<void> {
  await ensureSampleCar(page);
  await ensureEnglishUi(page);
  await page.goto('/settings/data');
  await dismissWhatsNewIfOpen(page);
}

function autoSection(page: Page, label = 'Backup reminder') {
  return page.locator(`section[aria-label="${label}"]`);
}

async function shotSection(page: Page, label: string, path: string): Promise<void> {
  const el = autoSection(page, label);
  await el.scrollIntoViewIfNeeded();
  await page.evaluate((sel) => {
    document.querySelector(sel)?.scrollIntoView({ block: 'center' });
  }, `section[aria-label="${label}"]`);
  await el.screenshot({ path });
}

async function expectNoAppErrors(issues: { text: string }[]): Promise<void> {
  const real = issues.filter(
    (i) => !/Failed to load resource|net::ERR|openvan|CORS policy/i.test(i.text),
  );
  expect(real, real.map((i) => i.text).join('\n')).toEqual([]);
}

test('a downloaded export counts as a backup', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, false);
  await openSettings(page);

  const section = autoSection(page);
  await expect(section.getByText(/Last backup:/)).toContainText('Never');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^drivelog-backup-\d{4}-\d{2}-\d{2}\.json$/);

  await expect(section.getByText(/Last backup:/)).not.toContainText('Never');
  await shotSection(page, 'Backup reminder', '.qa/auto-backup-manual-en.png');
  await expectNoAppErrors(issues);
});

test('unsupported browser shows the export fallback, no folder picker', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, false);
  await openSettings(page);

  const section = autoSection(page);
  await expect(section.getByText(/can't save to folders/i)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Choose backup folder' })).toHaveCount(0);
  await shotSection(page, 'Backup reminder', '.qa/auto-backup-unsupported-en.png');
  await expectNoAppErrors(issues);
});

test('choose folder writes a dated copy and shows status', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, true);
  await openSettings(page);

  const section = autoSection(page);
  await section.getByRole('button', { name: 'Choose backup folder' }).click();
  await expect(section.getByText('My Backups')).toBeVisible();
  await expect(section.getByText('Backup saved', { exact: true })).toBeVisible();
  await expect(section.getByText(/Last backup:/)).toBeVisible();
  await expect(section.getByText('Never', { exact: true })).toHaveCount(0);

  const files = await page.evaluate(() => [...(window.__backupFiles?.entries() ?? [])]);
  expect(files.length).toBe(1);
  expect(files[0]![0]).toMatch(/^drivelog-backup-\d{4}-\d{2}-\d{2}\.json$/);
  expect(JSON.parse(files[0]![1]).version).toBe(8); // BACKUP_VERSION

  await section.getByRole('button', { name: 'Back up now' }).click();
  await expect(section.getByText('Backup saved', { exact: true })).toBeVisible();
  const after = await page.evaluate(() => window.__backupFiles?.size ?? 0);
  expect(after).toBe(1); // same-day copy is overwritten, not duplicated

  await shotSection(page, 'Backup reminder', '.qa/auto-backup-en.png');
  await expectNoAppErrors(issues);
});

test('passphrase encrypts the copy; import decrypts it end to end', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, true);
  await openSettings(page);

  const section = autoSection(page);
  await section.getByRole('button', { name: 'Choose backup folder' }).click();
  await expect(section.getByText('My Backups')).toBeVisible();

  await section.getByLabel('Passphrase (optional)').fill('s3cret phrase');
  await section.getByRole('button', { name: 'Save passphrase' }).click();
  await expect(section.getByText('Passphrase saved')).toBeVisible();
  await section.getByRole('button', { name: 'Back up now' }).click();
  // The folder-link step's "Backup saved" can still be on screen; wait for the file.
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...(window.__backupFiles?.keys() ?? [])].some((n) => n.endsWith('.json.enc')),
      ),
    )
    .toBe(true);
  await expect(section.getByText('Backup saved', { exact: true })).toBeVisible();

  const enc = await page.evaluate(() => {
    const entries = [...(window.__backupFiles?.entries() ?? [])];
    return entries.find(([n]) => n.endsWith('.json.enc'));
  });
  expect(enc, 'encrypted copy written').toBeTruthy();
  const payload = JSON.parse(enc![1]);
  expect(payload.encrypted).toBe(true);
  expect(enc![1]).not.toContain('fillUps');

  await page.locator('#backup-import').setInputFiles({
    name: 'drivelog-backup.json.enc',
    mimeType: 'application/json',
    buffer: Buffer.from(enc![1]),
  });
  await expect(page.getByText('This file is encrypted. Enter its passphrase to import.')).toBeVisible();

  await page.getByLabel('File passphrase').fill('wrong');
  await page.getByRole('button', { name: 'Decrypt & import' }).click();
  await expect(page.getByText('Wrong passphrase or damaged file.')).toBeVisible();

  await page.getByLabel('File passphrase').fill('s3cret phrase');
  await page.getByRole('button', { name: 'Decrypt & import' }).click();
  await page.getByRole('button', { name: 'Merge with existing data' }).click();
  await expect(page.getByText('Backup restored')).toBeVisible();
  await expectNoAppErrors(issues);
});

test('stop unlinks the folder and returns to the chooser', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, true);
  await openSettings(page);

  const section = autoSection(page);
  await section.getByRole('button', { name: 'Choose backup folder' }).click();
  await expect(section.getByText('My Backups')).toBeVisible();
  await section.getByRole('button', { name: 'Stop reminder and unlink folder' }).click();
  await expect(section.getByRole('button', { name: 'Choose backup folder' })).toBeVisible();
  await expect(section.getByText('My Backups')).toHaveCount(0);
  await expectNoAppErrors(issues);
});

test('auto backup reads correctly in Arabic RTL', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, true);
  await openSettings(page);

  const section = autoSection(page);
  await section.getByRole('button', { name: 'Choose backup folder' }).click();
  await expect(section.getByText('My Backups')).toBeVisible();

  // Through the pages: a reload would lose the folder this test made up.
  const back = page.locator('app-page-header button').first();
  await back.click();
  await page.locator('a[href="/settings/look"]').click();
  await pickLanguage(page, 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await back.click();
  await page.locator('a[href="/settings/data"]').click();
  const ar = autoSection(page, 'تذكير بالنسخ الاحتياطي');
  await expect(ar.getByText('احفظ نسخة دلوقتي')).toBeVisible();
  await shotSection(page, 'تذكير بالنسخ الاحتياطي', '.qa/auto-backup-ar.png');
  await expectNoAppErrors(issues);
});
test('overdue backup warns on home and in settings', async ({ page }) => {
  const issues = watchConsole(page);
  await stubPicker(page, true);
  await openSettings(page);

  const section = autoSection(page);
  await section.getByRole('button', { name: 'Choose backup folder' }).click();
  await expect(section.getByText('My Backups')).toBeVisible();

  // Age the last copy beyond the weekly cadence, then reload.
  await page.evaluate(async () => {
    const req = indexedDB.open('drivelog');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('backupState', 'readwrite');
    const store = tx.objectStore('backupState');
    const getReq = store.get('backupState');
    const record = await new Promise<Record<string, unknown>>((resolve, reject) => {
      getReq.onsuccess = () => resolve(getReq.result as Record<string, unknown>);
      getReq.onerror = () => reject(getReq.error);
    });
    record['lastBackupAt'] = new Date(Date.now() - 8 * 86_400_000).toISOString();
    store.put(record);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  });

  await page.goto('/');
  await dismissWhatsNewIfOpen(page);
  const banner = page.getByRole('alert').filter({ hasText: /Weekly backup is waiting/i });
  await expect(banner).toBeVisible();
  await banner.screenshot({ path: '.qa/backup-overdue-home.png' });
  // The stub handle loses its methods across the IndexedDB reload, so the tap
  // cannot re-grant here and falls back to Settings (real handles keep methods;
  // the grant-then-write path is covered by auto-backup.spec.ts).
  await banner.click();
  await expect(page).toHaveURL(/\/settings\/data$/);
  await expect(autoSection(page).getByText(/Backup overdue/i)).toBeVisible();
  await expectNoAppErrors(issues);
});
