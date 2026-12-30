import { Injectable, inject } from '@angular/core';
import { Db } from '../data/db';
import { addDays, buildDueItems, todayDateOnly } from '../domain/dues';
import { countryFromCurrency } from '../domain/country';
import { finesReminder } from '../domain/fines';
import { activeMaintenanceDueRecords } from '../domain/maintenance-lifecycle';
import { buildMonthShare, monthShareIsEmpty } from '../domain/month-share';
import { nextOdometerAsk, odometerReadings } from '../domain/odometer-ask';
import { maintenanceRecordLabel, partDefinitionLabel } from '../domain/part-name';
import {
  PUSH_MONTH_GRACE_DAYS,
  buildMonthlyReminder,
  daysText,
  formatPush,
  mergePushDues,
  type PushDue,
  type PushReminder,
} from '../domain/push-schedule';
import { reminderLimits } from '../domain/reminder-limits';
import {
  dueCandidates,
  type LocalDue,
  type ReminderCandidate,
  type ReminderText,
} from '../domain/reminder-plan';
import { upcomingDocTitle } from '../domain/upcoming';
import { homeHealthSummary } from '../domain/vehicle-facts';
import type { MsgKey } from '../i18n/en';
import { I18n } from '../i18n/i18n';

/** Times an unanswered question is repeated before it goes quiet. */
const REPEATS = 4;

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** What there is to remind about, for the web's push service and for the phone's own alarms. */
@Injectable({ providedIn: 'root' })
export class ReminderSource {
  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);

  private readonly num = (n: number): string => this.i18n.formatNumber(n);

  /** Everything with a calendar date. */
  datedDues(): PushDue[] {
    const car = this.db.car();
    if (!car) {
      return [];
    }
    const settings = this.db.settings();
    const baseDues: PushDue[] = buildDueItems(
      settings,
      this.db.maintenance(),
      car.currentOdometer,
      todayDateOnly(),
      car,
    )
      .filter((d) => d.dueDate && (d.source !== 'maintenance' || settings.notifyMaintenance !== false))
      .map((d) => ({
        id: d.id,
        dueDate: d.dueDate!,
        label: this.i18n.t(d.labelKey as MsgKey, d.labelParams),
      }));
    // Vault documents (insurance, inspection, ...) push too; a vault
    // license/registration replaces the Car date, like the Upcoming page.
    const docDues: PushDue[] = this.db.vehicleDocuments().map((doc) => ({
      id: `doc-${doc.id}`,
      dueDate: doc.expiryDate,
      label: upcomingDocTitle(doc.kind, doc.label, (key) => this.i18n.t(key as MsgKey)),
      kind: doc.kind,
    }));
    return mergePushDues(baseDues, docDues);
  }

  /**
   * "Your car this month": the summary of the current month goes out on the 1st of the
   * next one. Early in a month the previous summary is kept too, so opening the app on
   * the 1st (before the daily job runs) does not drop it. Empty months send nothing.
   */
  monthly(): PushReminder[] {
    const currency = this.db.settings().currency;
    const now = new Date();
    const dates = [now];
    if (now.getDate() <= PUSH_MONTH_GRACE_DAYS) {
      dates.unshift(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    }
    const out: PushReminder[] = [];
    for (const when of dates) {
      const share = buildMonthShare(
        this.db.fillUps(),
        this.db.maintenance(),
        this.db.breakdowns(),
        this.db.otherExpenses(),
        when,
      );
      if (monthShareIsEmpty(share)) {
        continue;
      }
      const month = this.i18n.formatDate(`${share.prefix}-01`, { month: 'long', year: 'numeric' });
      const parts = [
        this.i18n.t('notify.month.spent' as MsgKey, {
          month,
          total: this.i18n.formatMoney(share.total, currency, 0),
        }),
      ];
      if (share.km != null) {
        parts.push(
          this.i18n.t('notify.month.km' as MsgKey, {
            km: this.i18n.formatNumber(Math.round(share.km), { maximumFractionDigits: 0 }),
          }),
        );
      }
      if (share.fillCount) {
        parts.push(this.i18n.t('notify.month.fills' as MsgKey, { count: share.fillCount }));
      }
      const reminder = buildMonthlyReminder(
        share.prefix,
        `DriveLog · ${this.i18n.t('notify.month.title' as MsgKey)}`,
        parts.join(' · '),
      );
      if (reminder) {
        out.push(reminder);
      }
    }
    return out;
  }

  /** Dates and kms together, plus parts whose next service follows from a logged one. */
  localDues(): LocalDue[] {
    const byId = new Map<string, LocalDue>();
    for (const due of this.datedDues()) {
      byId.set(due.id, { id: due.id, label: due.label, dueDate: due.dueDate });
    }
    if (this.db.settings().notifyMaintenance === false) {
      return [...byId.values()];
    }
    const t = (key: string) => this.i18n.t(key as MsgKey);
    const rows = activeMaintenanceDueRecords(this.db.maintenance());
    for (const row of rows) {
      if (row.dueKm == null && !row.dueDate) {
        continue;
      }
      const id = `maint-${row.id}`;
      byId.set(id, {
        ...byId.get(id),
        id,
        label: maintenanceRecordLabel(row, this.db.catalog(), t),
        ...(row.dueKm != null ? { dueKm: row.dueKm } : {}),
      });
    }
    const covered = this.explicitParts();
    for (const item of homeHealthSummary(this.db).facts?.healthItems ?? []) {
      // No logged service means the due km would start from a guess.
      if (item.lastServiceOdo == null || covered.has(item.partDefinitionId)) {
        continue;
      }
      if (item.dueKm != null || item.dueDate) {
        byId.set(`part-${item.partDefinitionId}`, {
          id: `part-${item.partDefinitionId}`,
          label: partDefinitionLabel(item.part, t),
          ...(item.dueKm != null ? { dueKm: item.dueKm } : {}),
          ...(item.dueDate ? { dueDate: item.dueDate } : {}),
        });
      }
    }
    return [...byId.values()];
  }

  /** Parts the schedule already speaks for, so the health check stays quiet about them. */
  scheduledParts(): Set<string> {
    const parts = this.explicitParts();
    for (const due of this.localDues()) {
      if (due.id.startsWith('part-')) {
        parts.add(due.id.slice('part-'.length));
      }
    }
    return parts;
  }

  private explicitParts(): Set<string> {
    return new Set(
      activeMaintenanceDueRecords(this.db.maintenance())
        .filter((row) => row.partDefinitionId && (row.dueKm != null || row.dueDate))
        .map((row) => row.partDefinitionId!),
    );
  }

  /** Everything the phone may say, now and later. */
  candidates(now: Date): ReminderCandidate[] {
    const car = this.db.car();
    if (!car) {
      return [];
    }
    const today = todayDateOnly(now);
    const limits = reminderLimits(this.db.settings());
    const dues = this.localDues();
    const kinds = new Map(this.datedDues().map((d) => [d.id, d.kind]));
    return [
      ...dueCandidates(dues, car.currentOdometer, today, limits, (due, stage, by) => ({
        url: /^(maint|part)-/.test(due.id) ? '/maintenance' : '/vault',
        text: (day) =>
          by === 'km'
            ? this.kmText(due, stage, car.currentOdometer)
            : formatPush(
                {
                  id: `${due.id}.${stage}.${due.dueDate!}`,
                  fireOn: day,
                  expireOn: day,
                  title: '',
                  body: due.label,
                  kind:
                    kinds.get(due.id) ?? (/^(maint|part)-/.test(due.id) ? 'maint' : due.id),
                  item: due.label,
                  due: due.dueDate!,
                },
                day,
                this.i18n.language(),
                this.num,
              ),
      })),
      ...this.odometerCandidates(dues, limits, today),
      ...this.monthly().map(
        (r): ReminderCandidate => ({
          key: r.id,
          channel: 'summary',
          fireOn: r.fireOn,
          expireOn: r.expireOn,
          url: '/',
          text: () => ({ title: r.title, body: r.body }),
        }),
      ),
      ...this.backupCandidates(),
      ...this.finesCandidates(),
    ];
  }

  /** Egypt only: the page behind it leads to the Egyptian prosecution's site. */
  private finesCandidates(): ReminderCandidate[] {
    if (countryFromCurrency(this.db.settings().currency) !== 'EG') {
      return [];
    }
    return this.datedDues()
      .filter((due) => (due.kind ?? due.id) === 'registration')
      .flatMap((due): ReminderCandidate[] => {
        const days = finesReminder(due.dueDate, this.db.car()?.finesCheckedAt);
        return days
          ? [
              {
                key: `fines.${due.dueDate}`,
                channel: 'dues',
                ...days,
                url: '/fines',
                text: () => ({
                  title: this.i18n.t('notify.fines.title'),
                  body: this.i18n.t('notify.fines.body', { date: due.dueDate }),
                }),
              },
            ]
          : [];
      });
  }

  private kmText(due: LocalDue, stage: 'soon' | 'overdue', odometer: number): ReminderText {
    const left = due.dueKm! - odometer;
    const body =
      left > 0 ? 'notify.km.left' : left < 0 ? 'notify.km.over' : 'notify.km.reached';
    return {
      title: this.i18n.t(stage === 'overdue' ? 'notify.km.overTitle' : 'notify.km.soonTitle'),
      body: `${due.label}\n${this.i18n.t(body, { left: Math.abs(left), km: odometer })}`,
    };
  }

  private odometerCandidates(
    dues: readonly LocalDue[],
    limits: { askDays: number; soonKm: number },
    today: string,
  ): ReminderCandidate[] {
    const car = this.db.car()!;
    const ask = nextOdometerAsk({
      readings: odometerReadings(car, [
        ...this.db.fillUps(),
        ...this.db.maintenance(),
        ...this.db.breakdowns(),
      ]),
      kmDues: dues.flatMap((d) => (d.dueKm != null ? [{ label: d.label, dueKm: d.dueKm }] : [])),
      askDays: limits.askDays,
      soonKm: limits.soonKm,
      today,
    });
    if (!ask) {
      return [];
    }
    const { last, nearest } = ask;
    // A long silence before the app was installed still leads to one question.
    const skipped = Math.max(0, Math.floor(daysBetween(ask.on, today) / limits.askDays));
    return Array.from({ length: REPEATS }, (_, i): ReminderCandidate => {
      const n = skipped + i;
      const fireOn = addDays(ask.on, n * limits.askDays);
      return {
        key: `odometer.${last.date}.${last.km}.${n}`,
        channel: 'odometer',
        fireOn,
        expireOn: addDays(fireOn, limits.askDays - 1),
        url: '/settings#odometer',
        text: (day) => {
          const read = this.i18n.t('notify.odo.last', {
            km: last.km,
            days: daysText(
              Math.max(1, daysBetween(last.date, day)),
              this.i18n.language(),
              this.num,
            ),
          });
          return {
            title: this.i18n.t('notify.odo.title'),
            body: nearest
              ? `${read} ${this.i18n.t('notify.odo.left', { left: nearest.leftKm, item: nearest.label })}`
              : read,
          };
        },
      };
    });
  }

  /** The daily copy stays on the phone. This one asks to send it somewhere else. */
  private backupCandidates(): ReminderCandidate[] {
    const state = this.db.backupState();
    const from = state?.lastSharedAt ?? state?.firstRunAt;
    if (!from || !Number.isFinite(Date.parse(from))) {
      return [];
    }
    const start = todayDateOnly(new Date(from));
    const skipped = Math.max(0, Math.floor(daysBetween(start, todayDateOnly()) / 7) - 1);
    return Array.from({ length: REPEATS }, (_, i): ReminderCandidate => {
      const n = skipped + i + 1;
      const fireOn = addDays(start, n * 7);
      return {
        key: `backup.${start}.${n}`,
        channel: 'backup',
        fireOn,
        expireOn: addDays(fireOn, 6),
        url: '/settings',
        action: 'send-backup',
        text: () => ({
          title: this.i18n.t('notify.backup.title'),
          body: state?.lastSharedAt
            ? this.i18n.t('notify.backup.last', { date: this.i18n.formatDate(start) })
            : this.i18n.t('notify.backup.never'),
        }),
      };
    });
  }
}
