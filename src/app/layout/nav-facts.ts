import { Injectable, computed, inject } from '@angular/core';
import { Db } from '../data/db';
import { maintenanceRecordLabel } from '../domain/part-name';
import { reminderLimits } from '../domain/reminder-limits';
import { buildUpcoming, type UpcomingItem } from '../domain/upcoming';
import { daysUntilExpiry } from '../domain/vehicle-docs';
import type { MsgKey } from '../i18n/en';
import { I18n } from '../i18n/i18n';
import { AutoBackup } from '../pwa/auto-backup';

/** What the bottom bar counts and what the add sheet reminds of. Saved records only. */
@Injectable({ providedIn: 'root' })
export class NavFacts {
  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);
  private readonly backup = inject(AutoBackup);

  private readonly due = computed((): UpcomingItem[] => {
    const car = this.db.car();
    return car
      ? buildUpcoming({
          maintenance: this.db.maintenance(),
          documents: this.db.vehicleDocuments(),
          odometer: car.currentOdometer,
          licenseExpiry: car.licenseExpiry,
          registrationExpiry: car.registrationExpiry,
          limits: reminderLimits(this.db.settings()),
        })
      : [];
  });
  private readonly services = computed(() => this.due().filter((item) => item.maintenanceId));
  private readonly papers = computed(() =>
    this.due().filter((item) => !item.maintenanceId && !item.yearly),
  );

  /** Services whose time has come or is close. */
  readonly service = computed(() => this.services().filter((i) => i.status !== 'future').length);
  readonly serviceLate = computed(() => this.services().some((i) => i.status === 'overdue'));
  /** A paper runs out soon, or the weekly copy was missed. */
  readonly more = computed(
    () => this.papers().some((item) => item.status !== 'future') || this.backup.overdue(),
  );

  readonly lastFill = computed((): string | null => {
    const last = this.db.fillUps().reduce((max, row) => (row.date > max ? row.date : max), '');
    return last ? this.i18n.t('add.last', { date: this.day(last) }) : null;
  });
  readonly nextService = computed((): string | null => {
    const next = this.services()[0];
    const row = this.db.maintenance().find((m) => m.id === next?.maintenanceId);
    return row
      ? this.i18n.t('add.next', {
          name: maintenanceRecordLabel(row, this.db.catalog(), (key) => this.i18n.t(key as MsgKey)),
        })
      : null;
  });
  readonly nextPaper = computed((): string | null => {
    const next = this.papers().find((item) => item.dueDate);
    if (!next?.dueDate) {
      return null;
    }
    const days = daysUntilExpiry(next.dueDate);
    return this.i18n.t(days < 0 ? 'vault.daysOver' : 'vault.daysLeft', { days: Math.abs(days) });
  });

  private day(date: string): string {
    return this.i18n.formatDate(date, { day: 'numeric', month: 'long' });
  }
}
