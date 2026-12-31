import { Injectable, signal } from '@angular/core';

const KEY = 'drivelog.openings';

/** Counts how often the app came to the screen: started, or came back to it. */
@Injectable({ providedIn: 'root' })
export class Openings {
  private readonly counted = signal(next());
  readonly count = this.counted.asReadonly();

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.counted.set(next());
    });
  }
}

function next(): number {
  try {
    const last = Number(localStorage.getItem(KEY) ?? -1);
    const now = Number.isSafeInteger(last) ? last + 1 : 0;
    localStorage.setItem(KEY, String(now));
    return now;
  } catch {
    return 0;
  }
}
