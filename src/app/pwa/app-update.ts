import { Injectable, computed, signal } from '@angular/core';
import { APP_VERSION } from '../core/config';
import { isNative } from '../core/platform';

/** GitHub's list of releases. The app's own have a tag that starts with app-v. */
const RELEASES = 'https://api.github.com/repos/abdalahshaban07/DriveLog/releases?per_page=30';
const STATE_KEY = 'drivelog.app.update';
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** drivelog-0.9-57.apk: the version people see, and Android's number that grows every build. */
const APK = /^drivelog-(\d[\w.]*)-(\d+)\.apk$/;

export interface AppRelease {
  version: string;
  build: number;
  url: string;
}

interface State {
  checkedAt?: number;
  found?: AppRelease | null;
  /** The build the user said "later" to. The next one asks again. */
  later?: number;
}

/** The newest published app, or null when this one is the newest. */
export function newerRelease(releases: unknown, build: number): AppRelease | null {
  if (!Array.isArray(releases)) {
    return null;
  }
  const found = releases
    .filter((r) => String(r?.tag_name ?? '').startsWith('app-v') && r.draft !== true)
    .flatMap((r) => (Array.isArray(r.assets) ? r.assets : []))
    .flatMap((a): AppRelease[] => {
      const name = APK.exec(String(a?.name ?? ''));
      const url = String(a?.browser_download_url ?? '');
      return name && url.startsWith('https://github.com/')
        ? [{ version: name[1]!, build: Number(name[2]), url }]
        : [];
    })
    .sort((a, b) => b.build - a.build)[0];
  return found && found.build > build ? found : null;
}

/** Phone app only. A copy from outside Google Play has nobody else to tell it about a new one. */
@Injectable({ providedIn: 'root' })
export class AppUpdate {
  private readonly state = signal<State>(readState());
  /** This app's own version and build, for the About page. */
  readonly installed = signal<{ version: string; build: number } | null>(null);
  /** Build of a downloaded update that starts the next time the app opens, or 0. */
  readonly ready = signal(0);

  readonly newer = computed(() => {
    const found = this.state().found;
    const mine = this.installed();
    return found && mine && found.build > Math.max(mine.build, this.ready()) ? found : null;
  });
  readonly offer = computed(() => {
    const newer = this.newer();
    return newer && this.state().later !== newer.build ? newer : null;
  });

  async check(now = Date.now(), force = false): Promise<void> {
    if (!isNative()) {
      return;
    }
    try {
      const { Phone } = await import('../core/phone');
      const { build, ready } = force
        ? await Phone.lookForPages().catch(() => Phone.pages())
        : await Phone.pages();
      this.installed.set({ version: APP_VERSION, build });
      this.ready.set(ready);
      if (!force && now - (this.state().checkedAt ?? 0) < CHECK_EVERY_MS) {
        return;
      }
      if ((await Phone.fromStore()).fromStore) {
        return;
      }
      const res = await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json' } });
      if (res.ok) {
        this.save({ checkedAt: now, found: newerRelease(await res.json(), build) });
      }
    } catch {
      // Offline. The next start asks again.
    }
  }

  /** Does now what the next start would do. */
  openReady(): void {
    void import('../core/phone').then(({ Phone }) => Phone.openNewPages());
  }

  later(): void {
    this.save({ later: this.newer()?.build });
  }

  /** The browser downloads the file, and Android asks before it installs it. */
  download(): void {
    const newer = this.newer();
    if (newer) {
      window.open(newer.url, '_blank');
      this.later();
    }
  }

  private save(change: State): void {
    this.state.update((s) => ({ ...s, ...change }));
    localStorage.setItem(STATE_KEY, JSON.stringify(this.state()));
  }
}

function readState(): State {
  try {
    return (JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as State | null) ?? {};
  } catch {
    return {};
  }
}
