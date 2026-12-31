import { Injectable, Injector, computed, effect, inject } from '@angular/core';
import type { WidgetTexts } from '../core/phone';
import { isNative } from '../core/platform';
import { Db } from '../data/db';
import { todayDateOnly } from '../domain/dues';
import { fuelDashboardMetrics } from '../domain/fuel-dashboard';
import { occasionOn } from '../domain/occasions';
import { reminderLimits } from '../domain/reminder-limits';
import { nearestDue } from '../domain/reminder-plan';
import { I18n } from '../i18n/i18n';
import { ReminderSource } from './reminder-source';

/** The splash in index.html reads it before the app is there. */
export const GLANCE_KEY = 'drivelog.glance';

/**
 * The car in three lines, ready to print, for what shows while the app is closed: the
 * splash and the home screen widget. Dates and km are written as they are, never as "3
 * days left", because nothing updates them until the app is opened again.
 */
export interface Glance {
  lang: 'ar' | 'en';
  km: number;
  title: string;
  /** Empty when nothing is due. */
  next: string;
  /** No crescent on the splash in Ramadan. */
  plain?: true;
}

@Injectable({ providedIn: 'root' })
export class GlanceSource {
  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);
  private readonly source = inject(ReminderSource);
  private readonly injector = inject(Injector);

  readonly glance = computed((): Glance | null => {
    const car = this.db.car();
    if (!car) {
      return null;
    }
    return {
      lang: this.i18n.language(),
      km: car.currentOdometer,
      title: car.nickname,
      next: this.next(car.currentOdometer),
      ...(occasionOn(this.db.settings(), 'splash') ? {} : { plain: true as const }),
    };
  });

  /** The month is named, so its total stays true after the month is over. */
  readonly widget = computed((): WidgetTexts | null => {
    const glance = this.glance();
    if (!glance) {
      return null;
    }
    const now = new Date();
    const fuel = fuelDashboardMetrics(this.db.fillUps(), 'all', now);
    return {
      rtl: glance.lang === 'ar',
      title: glance.title,
      add: `+ ${this.i18n.t('widget.fill')}`,
      average:
        fuel.recentL100 == null
          ? '—'
          : this.i18n.formatUnit(
              fuel.recentL100,
              fuel.gas ? 'common.m3Per100' : 'common.lPer100',
              1,
            ),
      averageLabel: this.i18n.t('widget.average'),
      month: this.i18n.formatMoney(fuel.monthSpend, this.db.settings().currency),
      monthLabel: this.i18n.t('widget.month', {
        month: this.i18n.formatDate(now, { month: 'long' }),
      }),
      next: glance.next,
    };
  });

  start(): void {
    if (isNative()) {
      effect(
        () => {
          const texts = this.widget() ?? undefined;
          void import('../core/phone')
            .then(({ Phone }) => Phone.showWidget({ texts }))
            .catch((e: unknown) => console.error('the widget was not updated', e));
        },
        { injector: this.injector },
      );
    }
    effect(
      () => {
        const glance = this.glance();
        try {
          if (glance) {
            localStorage.setItem(GLANCE_KEY, JSON.stringify(glance));
          } else {
            localStorage.removeItem(GLANCE_KEY);
          }
        } catch {
          /* private mode: the splash spells the name instead */
        }
      },
      { injector: this.injector },
    );
  }

  private next(odometer: number): string {
    const today = todayDateOnly();
    const due = nearestDue(
      this.source.localDues(),
      odometer,
      today,
      reminderLimits(this.db.settings()),
    );
    if (!due) {
      return '';
    }
    const km = due.dueKm != null ? this.i18n.formatNumber(due.dueKm) : '';
    const date = due.dueDate
      ? this.i18n.formatDate(due.dueDate, { day: 'numeric', month: 'long', year: 'numeric' })
      : '';
    const key = km && date ? 'glance.nextBoth' : km ? 'glance.nextKm' : 'glance.nextDate';
    const late = (due.dueKm ?? Infinity) <= odometer || (due.dueDate ?? today) < today;
    const when = this.i18n.t(late ? 'glance.late' : 'glance.next');
    return this.i18n.t(key, { when, item: due.label, km, date });
  }
}
