import { Location } from '@angular/common';
import { Injectable, Injector, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';
import { AppShortcuts } from '@capawesome/capacitor-app-shortcuts';
import { CapacitorShareTarget, type SharedFile } from '@capgo/capacitor-share-target';
import { Phone } from '../core/phone';
import { checkReader, readerFiles } from '../core/reader-files';
import { Db } from '../data/db';
import { I18n } from '../i18n/i18n';
import { LocalReminders } from './local-reminders';
import { keepSharedFillImage } from './share-target';

/** Long press on the app icon. The id is the page it opens. */
const SHORTCUTS = [
  { id: '/fill-up', label: 'shortcut.fillUp', androidIcon: 'ic_shortcut_fuel' },
  { id: '/maintenance', label: 'shortcut.maintenance', androidIcon: 'ic_shortcut_wrench' },
  { id: '/around', label: 'shortcut.around', androidIcon: 'ic_shortcut_pin' },
] as const;

/** Late enough not to slow the start, and not for someone who only looks at a number. */
const READER_AFTER_MS = 20_000;

/** Pages with nothing behind them: Back leaves the app, as it does in every Android app. */
export function isRoot(path: string, hasCar: boolean, broken: boolean): boolean {
  return path === '/' || (path === '/welcome' && !hasCar) || (path === '/setup' && broken);
}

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
    setTimeout(() => void this.getReader(), READER_AFTER_MS);
    void App.addListener('backButton', () => this.back());
    void AppShortcuts.addListener('click', ({ shortcutId }) => {
      if (SHORTCUTS.some((s) => s.id === shortcutId)) {
        void this.router.navigateByUrl(shortcutId);
      }
    });
    void CapacitorShareTarget.addListener('shareReceived', ({ files }) => {
      const photo = files.find((f) => f.mimeType.startsWith('image/'));
      if (photo) {
        this.openPhoto(photo).catch((e: unknown) => console.error('shared photo was not read', e));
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
        this.i18n.chrome();
        this.i18n.pageInk();
        this.db.settings().look;
        // Read when it paints: several changes can wait for the splash, and they end in any order.
        void splashGone().then(() => {
          const { color, colorScheme } = this.i18n.chrome();
          const ink = this.i18n.pageInk();
          return Phone.paintBars({
            color: ink ?? pageColor(document) ?? color,
            dark: ink !== null || colorScheme === 'dark',
          });
        });
      },
      { injector: this.injector },
    );
  }

  /**
   * The receipt reader is not in the app, so the first scan would have to wait for it. On
   * Wi-Fi it comes by itself, once, and then every scan works without internet.
   */
  private async getReader(): Promise<void> {
    const { connection } = navigator as Navigator & { connection?: { type?: string } };
    if (connection?.type === 'wifi' && this.db.car() && !(await checkReader())) {
      await readerFiles().catch((e: unknown) => console.warn('no receipt reader yet', e));
    }
  }

  /** A photo shared from another app goes to the fill-up page, like on the website. */
  private async openPhoto(photo: SharedFile): Promise<void> {
    const res = await fetch(Capacitor.convertFileSrc(photo.uri));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    await keepSharedFillImage(new Blob([await res.blob()], { type: photo.mimeType }), photo.name);
    await Filesystem.deleteFile({ path: photo.uri }).catch((e: unknown) =>
      console.warn('the copy of the shared photo stays until tomorrow', e),
    );
    // An open fill-up page has already looked for a photo, so it has to open again.
    await this.router.navigateByUrl('/more', { skipLocationChange: true });
    await this.router.navigateByUrl('/fill-up?shared=1');
  }

  private back(): void {
    if (closeTopLayer(document)) {
      return;
    }
    // Not router.url: that one is late while a page is still changing, and a quick second tap
    // on Back would be lost.
    const path = this.location.path().split(/[?#]/)[0] || '/';
    if (isRoot(path, !!this.db.car(), this.db.error() !== null)) {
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
