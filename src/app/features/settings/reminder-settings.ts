import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Phone } from '../../core/phone';
import { Db } from '../../data/db';
import { daysText } from '../../domain/push-schedule';
import {
  ASK_DAYS_OPTIONS,
  reminderLimits,
  SOON_DAYS_OPTIONS,
  SOON_KM_OPTIONS,
  type ReminderLimits,
} from '../../domain/reminder-limits';
import { I18n } from '../../i18n/i18n';
import { LocalReminders } from '../../pwa/local-reminders';
import { Notify } from '../../pwa/notify';
import { SelectField } from '../../ui/select-field';

/** Phone app only: when Android reminds, and a way to see that it does. */
@Component({
  selector: 'app-reminder-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectField],
  templateUrl: './reminder-settings.html',
  styleUrl: './settings.scss',
})
export class ReminderSettings {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);
  private readonly notify = inject(Notify);
  private readonly reminders = inject(LocalReminders);

  readonly testSent = signal(false);
  readonly noWidget = signal(false);
  readonly seasonIcon = signal(true);
  readonly blocked = computed(() => this.notify.permission() === 'denied');
  readonly limits = computed(() => reminderLimits(this.db.settings()));

  readonly hourOptions = computed(() =>
    Array.from({ length: 24 }, (_, hour) => ({
      value: String(hour),
      label: this.i18n.formatDate(new Date(2026, 0, 1, hour), { hour: 'numeric', hour12: true }),
    })),
  );
  readonly dayOptions = computed(() =>
    SOON_DAYS_OPTIONS.map((n) => ({ value: String(n), label: this.days(n) })),
  );
  readonly kmOptions = computed(() =>
    SOON_KM_OPTIONS.map((n) => ({ value: String(n), label: this.i18n.t('reminders.km', { n }) })),
  );
  readonly askOptions = computed(() =>
    ASK_DAYS_OPTIONS.map((n) => ({
      value: String(n),
      label: n
        ? this.i18n.t('reminders.askEvery', { days: this.days(n) })
        : this.i18n.t('reminders.askOff'),
    })),
  );

  constructor() {
    void Phone.seasonIcon().then(({ on }) => this.seasonIcon.set(on));
  }

  async setSeasonIcon(event: Event): Promise<void> {
    const { checked } = event.target as HTMLInputElement;
    this.seasonIcon.set((await Phone.seasonIcon({ on: checked })).on);
  }

  async set(key: keyof ReminderLimits, value: string): Promise<void> {
    await this.db.updateSettings({ reminderLimits: { ...this.limits(), [key]: Number(value) } });
  }

  async tryOne(): Promise<void> {
    await this.reminders.tryOne();
    this.testSent.set(true);
  }

  async addWidget(): Promise<void> {
    this.noWidget.set(!(await Phone.addWidget()).asked);
  }

  openSettings(): void {
    void Phone.openAppSettings();
  }

  private days(n: number): string {
    return daysText(n, this.i18n.language(), (v) => this.i18n.formatNumber(v));
  }
}
