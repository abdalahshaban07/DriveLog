import { Injectable, inject } from '@angular/core';
import { isNative } from '../core/platform';
import { Db } from '../data/db';
import { comingHolidays } from '../data/remote';
import { countryFromCurrency } from '../domain/country';
import { buildDueItems, todayDateOnly } from '../domain/dues';
import { firstDueHolidayNudge } from '../domain/holidays';
import { sampleDiscoveryHoliday } from '../domain/sample-data';
import type { MsgKey } from '../i18n/en';
import { I18n } from '../i18n/i18n';
import { Notify } from './notify';
import { PushSync } from './push-sync';
import { ReminderSource } from './reminder-source';

const TOLD_PREFIX = 'drivelog.holidayNotify.';

/** Tells once about a holiday that comes when something is due. */
@Injectable({ providedIn: 'root' })
export class HolidayReminder {
  private readonly db = inject(Db);
  private readonly notify = inject(Notify);
  private readonly i18n = inject(I18n);
  private readonly source = inject(ReminderSource);
  private readonly push = inject(PushSync);

  async check(): Promise<void> {
    const settings = this.db.settings();
    const car = this.db.car();
    if (settings.remindersEnabled !== true || this.notify.permission() !== 'granted' || !car) {
      return;
    }
    const today = todayDateOnly();
    // The phone's own alarms and the push service speak even while the app is closed.
    if (!isNative() && !this.push.isOn()) {
      for (const r of this.source.occasions()) {
        if (r.fireOn <= today && today <= r.expireOn) {
          await this.once(r.id, r.title, r.body);
        }
      }
    }
    const remote = await comingHolidays(countryFromCurrency(settings.currency), today);
    const demo = settings.sampleMode
      ? sampleDiscoveryHoliday(today, this.i18n.t('home.sample.holiday' as MsgKey))
      : null;
    const dues = buildDueItems(
      settings,
      this.db.maintenance(),
      car.currentOdometer,
      today,
      car,
    ).filter((d) => d.status === 'overdue' || d.status === 'dueSoon');
    const holiday = firstDueHolidayNudge(
      dues.map((d) => d.dueDate),
      demo ? [demo, ...remote] : remote,
      today,
    );
    if (holiday) {
      await this.once(
        holiday.date,
        this.i18n.t('notify.holiday.title' as MsgKey),
        this.i18n.t('notify.holiday.body' as MsgKey, {
          name: holiday.localName,
          date: holiday.date,
        }),
      );
    }
  }

  private async once(id: string, title: string, body: string): Promise<void> {
    const key = TOLD_PREFIX + id;
    try {
      if (localStorage.getItem(key)) {
        return;
      }
    } catch {
      /* storage blocked: fall through and notify */
    }
    if (await this.notify.showGeneric(title, body, key)) {
      try {
        localStorage.setItem(key, '1');
      } catch {
        /* ignore quota */
      }
    }
  }
}
