import { Injectable, InjectionToken, Injector, effect, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { Phone, type PriceWatchConfig } from '../core/phone';
import { Db } from '../data/db';
import { EG_FUEL_MIRRORS } from '../data/remote';
import { countryFromCurrency } from '../domain/country';
import { WATCHED_GRADES } from '../domain/models';
import { reminderHour, reminderLimits } from '../domain/reminder-limits';
import { planReminders, pruneTold } from '../domain/reminder-plan';
import { I18n } from '../i18n/i18n';
import { AutoBackup } from './auto-backup';
import { createChannels, onTap, schedulePlan, showTest } from './native-notify';
import { Notify } from './notify';
import { GRADE_KEYS } from './price-watch';
import { ReminderSource } from './reminder-source';

/** Everything that reaches Android. The tests stand in for it here. */
export const PHONE_ALARMS = new InjectionToken('PHONE_ALARMS', {
  providedIn: 'root',
  factory: () => ({
    createChannels,
    onTap,
    schedulePlan,
    showTest,
    watchPrices: (config: PriceWatchConfig) => Phone.watchPrices(config),
  }),
});

const TOLD_KEY = 'drivelog.local.told';
const ASKED_KEY = 'drivelog.local.asked';
const SETTLE_MS = 600;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Phone app only. Hands Android the reminders that follow from the records, again
 * after every change, so they arrive with the app closed and without internet.
 */
@Injectable({ providedIn: 'root' })
export class LocalReminders {
  private readonly phone = inject(PHONE_ALARMS);
  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);
  private readonly notify = inject(Notify);
  private readonly source = inject(ReminderSource);
  private readonly backup = inject(AutoBackup);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private started = false;
  /** In memory on purpose: a forced stop drops Android's alarms, so a new start plans again. */
  private lastPlan = '';

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.phone.onTap((url, action) => {
      void this.router.navigateByUrl(url);
      if (action === 'send-backup') {
        this.backup.sendCopy().catch((e: unknown) => console.error('copy was not sent', e));
      }
    });
    effect(
      () => {
        // Reading them here is what makes every save lead to a new plan.
        this.i18n.language();
        this.notify.permission();
        this.db.fuelPriceHistory();
        this.source.candidates(new Date());
        this.syncSoon();
      },
      { injector: this.injector },
    );
    effect(
      () => {
        this.i18n.language();
        void this.phone.createChannels((channel) => this.i18n.t(`notify.channel.${channel}`));
      },
      { injector: this.injector },
    );
    // The permission question waits for the end of the setup, see askOnce().
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        if (!read(ASKED_KEY, false)) {
          this.syncSoon();
        }
      });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.notify.refresh().then(() => this.syncSoon());
      } else if (this.timer) {
        // Leaving right after a save: Android may not come back to a timer.
        void this.sync();
      }
    });
  }

  private syncSoon(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => void this.sync(), SETTLE_MS);
  }

  /** Settings button: a real alarm, so it also proves the battery saver lets it through. */
  tryOne(): Promise<void> {
    return this.phone.showTest(this.i18n.t('notify.test.title'), this.i18n.t('notify.test.body'));
  }

  /** One at a time: two plans at once would leave both sets waiting. */
  sync(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queue = this.queue
      .then(() => this.run())
      .catch((e: unknown) => console.error('reminders were not scheduled', e));
    return this.queue;
  }

  private async run(): Promise<void> {
    await this.askOnce();
    const now = new Date();
    const settings = this.db.settings();
    const on = settings.remindersEnabled && this.notify.permission() === 'granted';
    const candidates = on ? this.source.candidates(now) : [];
    const stored = read<Record<string, number>>(TOLD_KEY, {});
    const told = on ? pruneTold(stored, candidates) : stored;
    const limits = reminderLimits(settings);
    const plan = planReminders(candidates, now, (day) => reminderHour(limits, day), told);
    const fingerprint = JSON.stringify(plan);
    // Nothing new since the last time: leave Android's alarms alone.
    if (this.lastPlan !== fingerprint) {
      await this.phone.schedulePlan(plan, now);
      this.lastPlan = fingerprint;
    }
    // What was planned and then cancelled was never said, so only the past is kept.
    const past = Object.entries(told).filter(([, at]) => at <= now.getTime());
    localStorage.setItem(
      TOLD_KEY,
      JSON.stringify(
        Object.fromEntries([...past, ...plan.map((r) => [r.key, r.at.getTime()] as const)]),
      ),
    );
    await this.watchPrices(
      on &&
        settings.notifyFuelPrices !== false &&
        countryFromCurrency(settings.currency) === 'EG',
    );
  }

  /**
   * Android shows its question once, so it waits until there is a real car. Not over
   * the setup either: after a restore that page says what came back.
   */
  private async askOnce(): Promise<void> {
    if (
      !this.db.car() ||
      this.db.settings().sampleMode ||
      this.router.url.startsWith('/setup') ||
      read(ASKED_KEY, false)
    ) {
      return;
    }
    localStorage.setItem(ASKED_KEY, 'true');
    if ((await this.notify.requestPermission()) === 'granted') {
      await this.db.updateSettings({ remindersEnabled: true });
    }
  }

  private async watchPrices(enabled: boolean): Promise<void> {
    const latest = this.db
      .fuelPriceHistory()
      .filter((row) => row.countryCode === 'EG')
      .sort((a, b) => a.day.localeCompare(b.day))
      .at(-1);
    await this.phone.watchPrices({
      enabled,
      urls: EG_FUEL_MIRRORS,
      country: 'EG',
      currency: 'EGP',
      locale: this.i18n.language() === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB',
      title: this.i18n.t('priceWatch.notifyTitle'),
      line: this.i18n.t('priceWatch.notifyLine'),
      grades: Object.fromEntries(WATCHED_GRADES.map((g) => [g, this.i18n.t(GRADE_KEYS[g])])),
      prices: Object.fromEntries(
        WATCHED_GRADES.flatMap((g) => (latest?.[g] != null ? [[g, latest[g]] as const] : [])),
      ),
    });
  }
}
