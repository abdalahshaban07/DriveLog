import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  _android as android,
  test as base,
  expect,
  type AndroidDevice,
  type Page,
} from '@playwright/test';

export const PKG = 'io.github.abdalahshaban07.drivelog';
/** ChoresJob.UPDATE: Android looks for new pages, also with the app closed. */
const UPDATE_JOB = 4110;
const SHOTS = 'test-results/native-shots';

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The installed app: its web page through Playwright, everything around it through adb. */
export class App {
  private current: Page | null = null;

  constructor(private readonly device: AndroidDevice) {}

  /** The running page, or a fresh start when nothing is attached. */
  open(): Promise<Page> {
    return this.current && !this.current.isClosed() ? Promise.resolve(this.current) : this.launch();
  }

  /** Straight to a plugin in the Android project, past the app's own code. */
  async native<T>(plugin: string, method: string, options: object = {}): Promise<T> {
    const page = await this.open();
    return page.evaluate(
      ([p, m, o]) =>
        (
          globalThis as unknown as {
            Capacitor: { nativePromise(p: string, m: string, o: object): Promise<T> };
          }
        ).Capacitor.nativePromise(p, m, o),
      [plugin, method, options] as const,
    ) as Promise<T>;
  }

  /** Every saved record of one kind, read from the database on the phone. */
  async rows(store: string): Promise<{ id: string }[]> {
    const { rows } = await this.native<{ rows: string[] }>('Records', 'getAll', { store });
    return rows.map((row) => JSON.parse(row) as { id: string });
  }

  /** Changes fields of one saved record behind the app's back. Reload the page to see it. */
  async change(store: string, id: string, fields: object): Promise<void> {
    const row = (await this.rows(store)).find((r) => r.id === id);
    if (!row) {
      throw new Error(`no ${id} in ${store}`);
    }
    await this.native('Records', 'write', {
      ops: [
        {
          kind: 'put',
          store,
          id,
          json: JSON.stringify({ ...row, ...fields }),
          at: new Date().toISOString(),
        },
      ],
    });
  }

  /** Has its own limit: while this waits, no test timeout can stop it. */
  sh(command: string, timeout = 60_000): string {
    return execFileSync('adb', ['shell', command], { encoding: 'utf8', timeout });
  }

  install(apk: string): void {
    execFileSync('adb', ['install', '-r', apk], { stdio: 'inherit', timeout: 180_000 });
    this.current = null;
  }

  uninstall(): void {
    try {
      execFileSync('adb', ['uninstall', PKG], { stdio: 'ignore' });
    } catch {
      // Not installed yet.
    }
  }

  /** Shortly after its own start Android sets the system colours and opens every screen again. */
  async awake(): Promise<void> {
    while (Number(this.sh('cat /proc/uptime').split('.')[0]) < 90) {
      await wait(1000);
    }
  }

  start(): void {
    this.sh(`am start -n ${PKG}/.MainActivity`);
  }

  async launch(): Promise<Page> {
    this.start();
    const page = await this.attach();
    for (let i = 0; i < 30 && !this.inFront().includes(PKG); i++) {
      await wait(500);
    }
    return page;
  }

  /** The page of the app that is already in front. */
  async attach(): Promise<Page> {
    // Playwright still lists the page of a process that has just died, so match
    // the one that is running now.
    for (let i = 0; i < 120; i++) {
      const pid = this.pid();
      const view = this.device.webViews().find((v) => v.pkg() === PKG && v.pid() === pid);
      if (view) {
        // Never answers when Android replaces the screen at this very moment.
        const page = await Promise.race([view.page(), wait(15_000).then(() => null)]);
        if (page && !page.isClosed()) {
          page.setDefaultTimeout(60_000);
          this.current = page;
          return page;
        }
      }
      await wait(500);
    }
    throw new Error('the app has no page to attach to');
  }

  /** The splash is gone, so a picture shows the page and not what covers it. */
  async settled(): Promise<void> {
    const page = await this.open();
    // The first start draws the 3D tour under the splash, without a graphics card.
    await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 60_000 });
    // Counted in real frames: the emulator draws far fewer of them than a phone.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          let left = 12;
          // Then whatever still moves on the page, except what never stops.
          const moving = (): boolean =>
            document
              .getAnimations()
              .some(
                (a) =>
                  a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
              );
          const until = performance.now() + 4000;
          const frame = (): void =>
            void (left-- > 0 || (moving() && performance.now() < until)
              ? requestAnimationFrame(frame)
              : done());
          frame();
        }),
    );
    await wait(300);
  }

  /** Times every change of page. Ask again later with the same call for what it saw. */
  async pageChanges(): Promise<Record<string, number>[]> {
    const page = await this.open();
    return page.evaluate(() => {
      type Row = Record<string, number>;
      const w = globalThis as unknown as { pageChanges?: Row[] };
      if (!w.pageChanges) {
        const rows: Row[] = (w.pageChanges = []);
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = ((update: () => Promise<void>) => {
          const from = performance.now();
          const row: Row = {};
          rows.push(row);
          // The app's own part. The rest is the browser taking a picture of the old page.
          const change = start(async () => {
            const begun = performance.now();
            await update();
            row['app'] = Math.round(performance.now() - begun);
          });
          const at = (name: string) => (): void => {
            row[name] = Math.round(performance.now() - from);
          };
          change.updateCallbackDone.then(at('built'), at('buildFailed'));
          change.ready.then(at('drawn'), at('skipped'));
          change.finished.then(at('finished'), at('stopped'));
          return change;
        }) as typeof document.startViewTransition;
      }
      return w.pageChanges;
    });
  }

  pid(): number {
    try {
      return Number(this.sh(`pidof ${PKG}`).trim());
    } catch {
      return 0;
    }
  }

  /** Killed the hard way, like a crash. Android also drops the app's alarms. */
  forceStop(): void {
    this.sh(`am force-stop ${PKG}`);
    this.current = null;
  }

  /** Sent to the background and cleared from memory, like a user who left the app. */
  async leaveAndKill(): Promise<void> {
    this.sh('input keyevent KEYCODE_HOME');
    // A look that found no server is repeated, and would start the app again right here.
    this.sh(`cmd jobscheduler cancel ${PKG} ${UPDATE_JOB} || true`);
    // Android refuses while it still counts the app as in use, right after a photo for example.
    for (let i = 0; i < 20 && this.pid(); i++) {
      await wait(1500);
      this.sh(`am kill ${PKG}`);
    }
    this.current = null;
  }

  /** What the user sees, system bars and dialogs included. */
  shot(name: string): void {
    mkdirSync(SHOTS, { recursive: true });
    execFileSync('bash', ['-c', `adb exec-out screencap -p > '${SHOTS}/${name}.png'`], {
      timeout: 60_000,
    });
  }

  /** Ids of the app's notifications that are in the shade now. */
  shown(): number[] {
    const found = this.sh('dumpsys notification --noredact').matchAll(
      new RegExp(`NotificationRecord\\(\\S+ pkg=${PKG} .*? id=(-?\\d+) `, 'g'),
    );
    return [...new Set([...found].map((m) => Number(m[1])))];
  }

  /** Activity that has the screen: ours, another app, or one of Android's questions. */
  inFront(): string {
    return (
      /topResumedActivity=.*? (\S+\/\S+)/.exec(this.sh('dumpsys activity activities'))?.[1] ?? ''
    );
  }

  /** Taps what Android itself shows, by its text. Waits until it is there. */
  async tap(text: RegExp): Promise<void> {
    let ui = '';
    for (let i = 0; i < 20; i++) {
      this.sh('uiautomator dump /sdcard/ui.xml || true');
      ui = this.sh('cat /sdcard/ui.xml || true');
      const node = ui.split('<node').find((n) => text.test(/ text="([^"]*)"/.exec(n)?.[1] ?? ''));
      const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node ?? '');
      if (box) {
        const [x1, y1, x2, y2] = box.slice(1).map(Number) as [number, number, number, number];
        this.sh(`input tap ${Math.round((x1 + x2) / 2)} ${Math.round((y1 + y2) / 2)}`);
        await wait(1000);
        // Android ignores a tap while its permission question is still sliding in.
        if (!this.inFront().includes('permissioncontroller')) {
          return;
        }
      }
      await wait(1000);
    }
    this.shot('no-such-text');
    throw new Error(`nothing on the screen says ${text}: ${ui.slice(0, 4000)}`);
  }

  /** Colours on the real screen, Android's bars included. */
  pixels(points: readonly (readonly [number, number])[]): string[] {
    const raw = execFileSync('adb', ['exec-out', 'screencap'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 60_000,
    });
    const [width, height] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
    const start = raw.length - width * height * 4;
    return points.map(([x, y]) => {
      const at = start + ((y < 0 ? height + y : y) * width + x) * 4;
      return `#${raw.subarray(at, at + 3).toString('hex')}`;
    });
  }

  /** A picture of the open shade. With `tap`, opens the notification with that title. */
  async shade(name: string, tap?: string): Promise<void> {
    this.sh('cmd statusbar expand-notifications');
    await wait(2500);
    this.shot(name);
    if (tap) {
      await this.tap(new RegExp(`^${tap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    } else {
      this.sh('cmd statusbar collapse');
    }
    await wait(1000);
  }

  /** Where the emulator says the phone is. */
  location({ lat, lon }: { lat: number; lon: number }): void {
    execFileSync('adb', ['emu', 'geo', 'fix', String(lon), String(lat)], {
      stdio: 'ignore',
      timeout: 20_000,
    });
  }

  /** Moves the phone's clock, so a reminder for next month can be seen today. */
  async clockTo(ms: number): Promise<void> {
    this.sh('settings put global auto_time 0');
    this.sh(`su 0 date @${Math.floor(ms / 1000)}`);
    await wait(1000);
  }

  /** A real restart. Nothing can attach to the page afterwards in this run. */
  restart(): void {
    this.current = null;
    execFileSync('adb', ['reboot'], { timeout: 60_000 });
    execFileSync('adb', ['wait-for-disconnect'], { timeout: 60_000 });
    execFileSync('adb', ['wait-for-device'], { timeout: 180_000 });
    this.sh('while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done', 240_000);
  }

  /** Everything that explains a failed test, saved next to the screenshots. */
  async evidence(name: string): Promise<void> {
    try {
      this.sh('true', 10_000);
    } catch {
      mkdirSync(SHOTS, { recursive: true });
      writeFileSync(`${SHOTS}/failed-the-emulator-died.txt`, name);
      return;
    }
    const parts: string[] = [];
    const add = (title: string, get: () => string): void => {
      try {
        parts.push(`== ${title}\n${get()}`);
      } catch (e) {
        parts.push(`== ${title}: ${String(e)}`);
      }
    };
    add('screen', () => (this.shot(`failed-${name}`), 'saved'));
    add('in front', () => this.inFront());
    const text = this.current?.evaluate(() => `${location.href}\n${document.body.innerText}`);
    const seen = await Promise.race([
      text,
      wait(5000).then(() => 'the page does not answer'),
    ]).catch((e: unknown) => String(e));
    add('page', () => seen ?? 'none');
    add('own log', () =>
      this.sh('logcat -d -s PriceJob ChoresJob WebUpdate Capacitor Capacitor/Console chromium | tail -80'),
    );
    add('log', () => this.sh('logcat -d -t 1500 | tail -700'));
    mkdirSync(SHOTS, { recursive: true });
    writeFileSync(`${SHOTS}/failed-${name}.txt`, parts.join('\n\n'));
  }

  forgetCrashes(): void {
    execFileSync('adb', ['logcat', '-b', 'crash', '-c']);
  }

  crashes(): string {
    return execFileSync('adb', ['logcat', '-d', '-b', 'crash'], { encoding: 'utf8' })
      .split('\n')
      .filter((line) => line.includes(PKG))
      .join('\n');
  }
}

export const test = base.extend<{ evidence: void }, { app: App }>({
  evidence: [
    async ({ app }, use, info) => {
      await use();
      if (info.status !== info.expectedStatus) {
        await app.evidence(info.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 40));
      }
    },
    { auto: true, timeout: 90_000 },
  ],
  app: [
    async ({}, use) => {
      const [device] = await android.devices({ omitDriverInstall: true });
      if (!device) {
        throw new Error('No Android device. Start an emulator first.');
      }
      await use(new App(device));
      await device.close().catch(() => undefined); // Gone after a restart.
    },
    { scope: 'worker', timeout: 120_000 },
  ],
});

export { expect };
