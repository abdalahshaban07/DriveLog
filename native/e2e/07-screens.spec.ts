import { expect, test, wait, type App } from './app';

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
  '/vault',
  '/upcoming',
  '/pre-trip',
  '/passport',
  '/assistant',
  '/settings',
  '/settings/features',
  '/help',
  '/legal',
  '/about',
  '/contact',
  '/welcome',
];
/** True on the website, wrong in an app. The welcome page is about the website. */
const WEB_WORDS = /browser|متصفح|\bPWA\b|Safari|Chrome|IndexedDB|site data|بيانات الموقع/i;

async function settings(app: App, change: object): Promise<void> {
  const [row] = await app.rows('settings');
  const at = new Date().toISOString();
  await app.native('Records', 'write', {
    ops: [
      {
        kind: 'put',
        store: 'settings',
        id: 'settings',
        json: JSON.stringify({ ...row, ...change }),
        at,
      },
    ],
  });
}

async function look(app: App, name: string): Promise<string[]> {
  const page = await app.open();
  const problems: string[] = [];
  for (const [i, path] of PAGES.entries()) {
    await page.goto(HOST + path);
    await page.locator('main.main').waitFor({ timeout: 60_000 });
    await wait(1500);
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
  test.setTimeout(420_000);
  await app.launch();
  await settings(app, { language: 'ar', theme: 'light' });
  expect(await look(app, 'ar')).toEqual([]);
});

test('every page in English, dark and without internet', async ({ app }) => {
  test.setTimeout(420_000);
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
