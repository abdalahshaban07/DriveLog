import { expect, PKG, test, type App } from './app';

/** Every page on a real screen, twice: Arabic and light, then English, dark and offline. */

const HOST = 'https://localhost';
const PAGES = [
  '/',
  '/fuel',
  '/around',
  '/fill-up',
  '/history/fill-ups',
  '/history/maintenance',
  '/maintenance',
  '/health',
  '/budget',
  '/parts/custom',
  '/insights',
  '/more',
  '/breakdowns',
  '/other-expenses',
  '/fines',
  '/vault',
  '/upcoming',
  '/pre-trip',
  '/passport',
  '/assistant',
  '/settings',
  '/settings/car',
  '/settings/look',
  '/settings/reminders',
  '/settings/occasions',
  '/settings/phone',
  '/settings/assistant',
  '/settings/data',
  '/settings/features',
  '/help',
  '/legal',
  '/about',
  '/contact',
  '/welcome',
];
/** Which of the pages, "2/3" for the second third: scripts/emulator-part.sh shares them out. */
const [share, shares] = (process.env['PAGES'] ?? '1/1').split('/').map(Number) as [number, number];

/** True on the website, wrong in an app. The welcome page is about the website. */
const WEB_WORDS = /browser|home-screen|متصفح|\bPWA\b|Safari|Chrome|IndexedDB|site data|بيانات الموقع/i;

const settings = (app: App, change: object): Promise<void> =>
  app.change('settings', 'settings', change);

async function look(app: App, name: string): Promise<string[]> {
  // Around asks for the location, and the question would cover every page after it.
  app.sh(`pm grant ${PKG} android.permission.ACCESS_FINE_LOCATION`);
  app.sh(`pm grant ${PKG} android.permission.ACCESS_COARSE_LOCATION`);
  const page = await app.open();
  const problems: string[] = [];
  for (const [i, path] of PAGES.entries()) {
    if (i % shares !== share - 1) {
      continue;
    }
    await page.goto(HOST + path);
    await page.locator('main.main').waitFor({ timeout: 60_000 });
    await app.settled();
    app.shot(`${name}-${String(i).padStart(2, '0')}${path.replaceAll('/', '_')}`);
    const { wide, text } = await page.evaluate(() => {
      // Closed help answers are part of the page too.
      document.querySelectorAll('details').forEach((d) => (d.open = true));
      const root = document.documentElement;
      return { wide: root.scrollWidth - root.clientWidth, text: document.body.innerText };
    });
    if (wide > 0) {
      problems.push(`${path} is ${wide}px too wide`);
    }
    const line = text.split('\n').find((l) => WEB_WORDS.test(l));
    if (line && path !== '/welcome') {
      problems.push(`${path} says: ${line.slice(0, 160)}`);
    }
  }
  return problems;
}

test('every page in Arabic and light', async ({ app }) => {
  test.setTimeout(560_000);
  await app.launch();
  await settings(app, { language: 'ar', theme: 'light' });
  expect(await look(app, 'ar')).toEqual([]);
});

test('every page in English, dark and without internet', async ({ app }) => {
  test.setTimeout(560_000);
  await app.launch();
  await settings(app, { language: 'en', theme: 'dark' });
  app.sh('cmd connectivity airplane-mode enable');
  try {
    expect(await look(app, 'en')).toEqual([]);
  } finally {
    app.sh('cmd connectivity airplane-mode disable');
    await settings(app, { language: 'ar', theme: 'system' });
    app.forceStop();
  }
});
