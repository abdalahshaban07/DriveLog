import { Injectable, signal } from '@angular/core';

const KEY = 'drivelog.openings';

/** Counts how often the app came to the screen: started, or came back to it. */
@Injectable({ providedIn: 'root' })
export class Openings {
  private readonly counted = signal(next());
  readonly count = this.counted.asReadonly();
  private visits = { opening: -1, of: new Map<string, number>() };

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.counted.set(next());
    });
  }

  /** How often `page` was already shown since the app last came to the screen. Counts this time. */
  visit(page: string): number {
    const opening = this.counted();
    if (this.visits.opening !== opening) this.visits = { opening, of: new Map() };
    const before = this.visits.of.get(page) ?? 0;
    this.visits.of.set(page, before + 1);
    return before;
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
