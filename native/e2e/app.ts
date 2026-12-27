import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import {
  _android as android,
  test as base,
  expect,
  type AndroidDevice,
  type Page,
} from '@playwright/test';

export const PKG = 'io.github.abdalahshaban07.drivelog';
const SHOTS = 'test-results/native-shots';

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The installed app: its web page through Playwright, everything around it through adb. */
export class App {
  private current: Page | null = null;

  constructor(private readonly device: AndroidDevice) {}

  /** The running page, or a fresh start when nothing is attached. */
  open(): Promise<Page> {
    return this.current ? Promise.resolve(this.current) : this.launch();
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

  sh(command: string): string {
    return execFileSync('adb', ['shell', command], { encoding: 'utf8' });
  }

  install(apk: string): void {
    execFileSync('adb', ['install', '-r', apk], { stdio: 'inherit' });
    this.current = null;
  }

  uninstall(): void {
    try {
      execFileSync('adb', ['uninstall', PKG], { stdio: 'ignore' });
    } catch {
      // Not installed yet.
    }
  }

  async launch(): Promise<Page> {
    this.sh(`am start -W -n ${PKG}/.MainActivity`);
    return this.attach();
  }

  /** The page of the app that is already in front. */
  async attach(): Promise<Page> {
    // Playwright still lists the page of a process that has just died, so match
    // the one that is running now.
    for (let i = 0; i < 120; i++) {
      const pid = this.pid();
      const view = this.device.webViews().find((v) => v.pkg() === PKG && v.pid() === pid);
      if (view) {
        const page = await view.page();
        page.setDefaultTimeout(20_000);
        this.current = page;
        return page;
      }
      await wait(500);
    }
    throw new Error('the app has no page to attach to');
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
    await wait(1500);
    this.sh(`am kill ${PKG}`);
    this.current = null;
  }

  /** What the user sees, system bars and dialogs included. */
  shot(name: string): void {
    mkdirSync(SHOTS, { recursive: true });
    execFileSync('bash', ['-c', `adb exec-out screencap -p > '${SHOTS}/${name}.png'`]);
  }

  /** Ids of the app's notifications that are in the shade now. */
  shown(): number[] {
    const found = this.sh('dumpsys notification --noredact').matchAll(
      new RegExp(`NotificationRecord\\(\\S+ pkg=${PKG} .*? id=(-?\\d+) `, 'g'),
    );
    return [...new Set([...found].map((m) => Number(m[1])))];
  }

  /** A picture of the open shade. With `tap`, opens the notification with that title. */
  async shade(name: string, tap?: string): Promise<void> {
    this.sh('cmd statusbar expand-notifications');
    await wait(2500);
    this.shot(name);
    if (tap) {
      this.sh('uiautomator dump /sdcard/ui.xml');
      const ui = this.sh('cat /sdcard/ui.xml');
      const node = ui.split('<node').find((n) => n.includes(`text="${tap}"`));
      const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node ?? '');
      if (!box) {
        throw new Error(`no notification says "${tap}": ${ui.slice(0, 4000)}`);
      }
      const [x1, y1, x2, y2] = box.slice(1).map(Number) as [number, number, number, number];
      this.sh(`input tap ${Math.round((x1 + x2) / 2)} ${Math.round((y1 + y2) / 2)}`);
    } else {
      this.sh('cmd statusbar collapse');
    }
    await wait(1000);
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
    execFileSync('adb', ['reboot']);
    execFileSync('adb', ['wait-for-disconnect'], { timeout: 60_000 });
    execFileSync('adb', ['wait-for-device'], { timeout: 180_000 });
    this.sh('while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done');
  }

  crashes(): string {
    return execFileSync('adb', ['logcat', '-d', '-b', 'crash'], { encoding: 'utf8' })
      .split('\n')
      .filter((line) => line.includes(PKG))
      .join('\n');
  }
}

export const test = base.extend<object, { app: App }>({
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
