import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { APP_VERSION } from '../core/config';
import { isNative } from '../core/platform';

/** GitHub's list of releases. The app's own have a tag that starts with app-v. */
const RELEASES = 'https://api.github.com/repos/abdalahshaban07/DriveLog/releases?per_page=30';
const STATE_KEY = 'drivelog.app.update';
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** Away for this long, coming back feels like opening the app. */
const AWAY_MS = 60 * 1000;
/** A download that says nothing for this long has stopped. */
const SILENCE_MS = 30 * 1000;
const DONE_SHOWS_MS = 8 * 1000;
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
  /** The build that ran last time, to say that this one is new. */
  ran?: number;
}

/** What the strip on top of every page says. */
export type UpdateStep = 'downloading' | 'ready' | 'opening' | 'done';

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
  private readonly router = inject(Router);
  private readonly load = () => import('../core/phone');
  private readonly state = signal<State>(readState());
  /** This app's own version and build, for the About page. */
  readonly installed = signal<{ version: string; build: number } | null>(null);
  /** Build of a downloaded update that starts the next time the app opens, or 0. */
  readonly ready = signal(0);
  /** How much of an update is here, 0 to 100, or null when none is coming in. */
  readonly progress = signal<number | null>(null);
  /** The About page asked: still looking, nothing newer, or no answer. */
  readonly answer = signal<'looking' | 'newest' | 'offline' | null>(null);
  private readonly opening = signal(false);
  private readonly done = signal(false);
  /** Build whose strip was put away. It still starts by itself. */
  private readonly hidden = signal(0);
  readonly step = computed((): UpdateStep | null => {
    if (this.opening()) {
      return 'opening';
    }
    if (this.progress() !== null) {
      return 'downloading';
    }
    if (this.ready() && this.hidden() !== this.ready()) {
      return 'ready';
    }
    return this.done() ? 'done' : null;
  });
  /** Something was typed or a photo was picked on this page. A new start would lose it. */
  private touched = false;
  private leftAt = 0;
  private silence: ReturnType<typeof setTimeout> | undefined;

  readonly newer = computed(() => {
    const found = this.state().found;
    const mine = this.installed();
    return found && mine && found.build > Math.max(mine.build, this.ready()) ? found : null;
  });
  readonly offer = computed(() => {
    const newer = this.newer();
    return newer && this.state().later !== newer.build ? newer : null;
  });

  /** Once, when the app opens: follows downloads, and starts a finished one at a good moment. */
  async start(): Promise<void> {
    if (!isNative()) {
      return;
    }
    this.watchPage();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.leftAt = Date.now();
      } else if (this.ready() && Date.now() - this.leftAt > AWAY_MS && !this.isBusy()) {
        this.openReady();
      } else {
        void this.check();
      }
    });
    const { Phone } = await this.load();
    await Phone.addListener('pagesProgress', ({ done, total }) => this.follow(done, total));
    const { build } = await Phone.pages();
    const before = this.state().ran;
    if (build !== before) {
      this.save({ ran: build });
      if (before && build > before) {
        this.done.set(true);
        setTimeout(() => this.done.set(false), DONE_SHOWS_MS);
      }
    }
    await this.check();
  }

  private watchPage(): void {
    const touch = (): void => {
      this.touched = true;
    };
    document.addEventListener('input', touch, true);
    document.addEventListener(
      'click',
      (e) => {
        if (e.target instanceof HTMLInputElement && e.target.type === 'file') {
          touch();
        }
      },
      true,
    );
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) {
        this.touched = false;
      }
    });
  }

  private isBusy(): boolean {
    return (
      this.touched ||
      !!document.activeElement?.matches('input, textarea, select, [contenteditable]') ||
      document.querySelector('dialog[open]') !== null
    );
  }

  private follow(done: number, total: number): void {
    this.progress.set(total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0);
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.progress.set(null), SILENCE_MS);
  }

  /** `force` is the button on the About page: look now, however short ago the last look was. */
  async check(now = Date.now(), force = false): Promise<void> {
    if (!isNative()) {
      return;
    }
    try {
      const { Phone } = await this.load();
      const { build, ready } = await Phone.pages();
      this.installed.set({ version: APP_VERSION, build });
      this.ready.set(ready);
      if (force) {
        this.answer.set('looking');
      }
      const found = await Phone.lookForPages({ ifDue: !force }).catch(() => null);
      this.progress.set(null);
      if (found) {
        this.ready.set(found.ready);
      }
      if (force) {
        this.answer.set(found ? (found.ready ? null : 'newest') : 'offline');
      }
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
    this.opening.set(true);
    void this.load().then(({ Phone }) => Phone.openNewPages());
  }

  hide(): void {
    this.hidden.set(this.ready());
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
