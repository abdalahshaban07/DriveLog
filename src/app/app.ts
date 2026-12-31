import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, take } from 'rxjs';
import { APP_VERSION } from './core/config';
import { Shell } from './layout/shell';

export const SPLASH_SESSION_KEY = 'drivelog-splash';
/** From its first frame: the drums settle, then the line under them is read. A tap skips it. */
const SPLASH_MS = 3400;
const SPLASH_FADE_MS = 350;

export function shouldShowSplash(
  storage: Pick<Storage, 'getItem'> | null,
  reducedMotion: boolean,
): boolean {
  if (reducedMotion) {
    return false;
  }
  try {
    return storage?.getItem(SPLASH_SESSION_KEY) !== '1';
  } catch {
    return true;
  }
}

/** How much longer the splash stays. One that has not been drawn yet gets all of its time. */
export function splashLeft(hold: number, drawnAt: string | undefined, now: number): number {
  return hold && Math.max(0, hold - (now - Number(drawnAt ?? now)));
}

export function markSplashSeen(storage: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    /* private mode */
  }
}

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Shell],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly version = APP_VERSION;

  constructor() {
    const reduced =
      typeof matchMedia !== 'undefined' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches;
    const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage;
    const hold = shouldShowSplash(storage, reduced) ? SPLASH_MS : 0;
    // The splash is in index.html, so it covers the page until the first screen is there.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => {
        markSplashSeen(storage);
        const splash = document.getElementById('splash');
        const timer = setTimeout(hideSplash, splashLeft(hold, splash?.dataset['at'], performance.now()));
        splash?.addEventListener('pointerdown', () => {
          clearTimeout(timer);
          hideSplash();
        });
      });
  }
}

function hideSplash(): void {
  const splash = document.getElementById('splash');
  splash?.classList.add('done');
  setTimeout(() => splash?.remove(), SPLASH_FADE_MS);
}
