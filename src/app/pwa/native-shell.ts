import { Location } from '@angular/common';
import { Injectable, Injector, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { AppShortcuts } from '@capawesome/capacitor-app-shortcuts';
import { Phone } from '../core/phone';
import { Db } from '../data/db';
import { I18n } from '../i18n/i18n';
import { LocalReminders } from './local-reminders';

/** Long press on the app icon. The id is the page it opens. */
const SHORTCUTS = [
  { id: '/fill-up', label: 'shortcut.fillUp', androidIcon: 'ic_shortcut_fuel' },
  { id: '/maintenance', label: 'shortcut.maintenance', androidIcon: 'ic_shortcut_wrench' },
  { id: '/around', label: 'shortcut.around', androidIcon: 'ic_shortcut_pin' },
] as const;

/** Pages with nothing behind them: Back leaves the app, as it does in every Android app. */
const ROOTS = ['/', '/setup', '/welcome'];

/** What a browser does around the page, done here for the phone app. Android only. */
@Injectable({ providedIn: 'root' })
export class NativeShell {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly i18n = inject(I18n);
  private readonly db = inject(Db);
  private readonly injector = inject(Injector);
  private readonly reminders = inject(LocalReminders);
  private started = false;

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.reminders.start();
    void App.addListener('backButton', () => this.back());
    void AppShortcuts.addListener('click', ({ shortcutId }) => {
      if (SHORTCUTS.some((s) => s.id === shortcutId)) {
        void this.router.navigateByUrl(shortcutId);
      }
    });
    effect(
      () => {
        void AppShortcuts.set({
          shortcuts: SHORTCUTS.map(({ id, label, androidIcon }) => ({
            id,
            title: this.i18n.t(label),
            description: this.i18n.t(label),
            androidIcon,
          })),
        });
      },
      { injector: this.injector },
    );
    effect(
      () => {
        const { color, colorScheme } = this.i18n.chrome();
        this.db.settings().look;
        void splashGone().then(() =>
          Phone.paintBars({ color: pageColor(document) ?? color, dark: colorScheme === 'dark' }),
        );
      },
      { injector: this.injector },
    );
  }

  private back(): void {
    if (closeTopLayer(document)) {
      return;
    }
    if (ROOTS.includes(this.router.url.split(/[?#]/)[0]!)) {
      void App.minimizeApp();
      return;
    }
    // A page opened from a notification or a shortcut has no page before it.
    if ((history.state as { navigationId?: number } | null)?.navigationId === 1) {
      void this.router.navigateByUrl('/');
      return;
    }
    this.location.back();
  }
}

/** Closes the menu, sheet or question on top, the way Escape does. False when there is none. */
export function closeTopLayer(doc: Document): boolean {
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  const menu = doc.querySelector('app-select-field.open');
  if (menu) {
    menu.dispatchEvent(escape());
    return true;
  }
  const dialog = [...doc.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) {
      dialog.close();
    }
    return true;
  }
  if (doc.querySelector('[role="dialog"][aria-modal="true"]')) {
    doc.dispatchEvent(escape());
    return true;
  }
  return false;
}

/** Every look has its own page colour. The bars continue it, so no strip shows at the edges. */
export function pageColor(doc: Document): string | null {
  const ctx = doc.createElement('canvas').getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.fillStyle = getComputedStyle(doc.body).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a === 255
    ? `#${[r, g, b].map((n) => n!.toString(16).padStart(2, '0')).join('')}`
    : null;
}

/** The splash has its own colour. The bars change with it, not before it. */
function splashGone(): Promise<void> {
  return new Promise((resolve) => {
    const look = (): void => {
      const splash = document.getElementById('splash');
      if (!splash || splash.classList.contains('done')) {
        resolve();
      } else {
        setTimeout(look, 50);
      }
    };
    look();
  });
}
