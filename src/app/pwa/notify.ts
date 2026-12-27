import { Injectable, signal } from '@angular/core';
import { isNative } from '../core/platform';
import type { DueItem } from '../domain/models';

@Injectable({ providedIn: 'root' })
export class Notify {
  private readonly native = isNative();
  /** Android answers later than a screen can wait, so the last answer is kept here. */
  private readonly phonePermission = signal<NotificationPermission>('default');

  /** Phone app: ask Android again. It can change in the phone's settings at any time. */
  async refresh(): Promise<void> {
    if (this.native) {
      await this.ask(false);
    }
  }

  private async ask(prompt: boolean): Promise<NotificationPermission> {
    try {
      const { readPermission } = await import('./native-notify');
      this.phonePermission.set(await readPermission(prompt));
    } catch (e) {
      console.error('notification permission is unknown', e);
    }
    return this.phonePermission();
  }

  supported(): boolean {
    return this.native || typeof Notification !== 'undefined';
  }

  permission(): NotificationPermission | 'unsupported' {
    if (!this.supported()) {
      return 'unsupported';
    }
    return this.native ? this.phonePermission() : Notification.permission;
  }

  async requestPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (!this.supported()) {
      return 'unsupported';
    }
    return this.native ? this.ask(true) : Notification.requestPermission();
  }

  /** True only when a notification actually reached the user. */
  async notifyDue(item: DueItem, title: string, body: string): Promise<boolean> {
    return this.show(title, body, item.id);
  }

  /** Generic tagged notification (health/budget/forecast). */
  showGeneric(title: string, body: string, tag: string): Promise<boolean> {
    return this.show(title, body, tag);
  }

  /** Deploy / new-version ping (tag = update so it replaces prior update toasts). */
  notifyUpdate(title: string, body: string): Promise<boolean> {
    return this.show(title, body, 'drivelog-update');
  }

  private async show(title: string, body: string, tag: string): Promise<boolean> {
    if (this.permission() !== 'granted') {
      return false;
    }
    try {
      if (this.native) {
        await (await import('./native-notify')).showNow(title, body, tag);
        return true;
      }
      // Page-context `new Notification` throws on Android; the service worker
      // registration is the reliable path there and fine everywhere else.
      const registration = await navigator.serviceWorker?.getRegistration();
      if (registration) {
        await registration.showNotification(title, { body, tag });
        return true;
      }
      new Notification(title, { body, tag });
      return true;
    } catch {
      return false;
    }
  }
}
