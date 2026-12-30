import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, take } from 'rxjs';
import { APP_VERSION } from './core/config';
import { Shell } from './layout/shell';

export const SPLASH_SESSION_KEY = 'drivelog-splash';
/** Long enough for the drums to settle and the line under them to be read. A tap skips it. */
const SPLASH_MS = 1900;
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
        const timer = setTimeout(hideSplash, Math.max(0, hold - performance.now()));
        document.getElementById('splash')?.addEventListener('pointerdown', () => {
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
