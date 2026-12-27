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

  get page(): Page {
    if (!this.current) {
      throw new Error('launch() first');
    }
    return this.current;
  }

  sh(command: string): string {
    return execFileSync('adb', ['shell', command], { encoding: 'utf8' });
  }

  install(apk: string): void {
    execFileSync('adb', ['install', '-r', apk], { stdio: 'inherit' });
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
    const view = await this.device.webView({ pkg: PKG }, { timeout: 60_000 });
    const page = await view.page();
    page.setDefaultTimeout(20_000);
    this.current = page;
    return page;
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
      await device.close();
    },
    { scope: 'worker', timeout: 120_000 },
  ],
});

export { expect };
