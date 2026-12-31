import { activeMaintenanceDueRecords } from './maintenance-lifecycle';
import {
  addDays,
  compareDateOnly,
  statusForDate,
  statusForKm,
  todayDateOnly,
  worseStatus,
} from './dues';
import { maintenanceRecordLabel, type NamedPart } from './part-name';
import { DEFAULT_LIMITS, type ReminderLimits } from './reminder-limits';
import { daysUntilExpiry } from './vehicle-docs';
import type { DateOnly, DueStatus, Maintenance, VehicleDocKind, VehicleDocument } from './models';

/** Dated rows inside this window, plus anything already overdue. */
const UPCOMING_DAYS = 90;

export type UpcomingItem = {
  id: string;
  route: '/maintenance' | '/vault';
  status: DueStatus;
  dueDate?: DateOnly;
  dueKm?: number;
  /** No calendar date — sorts after dated rows in the same status. */
  kmOnly: boolean;
  maintenanceId?: string;
  docKind?: VehicleDocKind;
  docLabel?: string;
  /** Comes back every year, so it never runs out. */
  yearly?: true;
};

function dateInHorizon(due: DateOnly, today: DateOnly): boolean {
  return compareDateOnly(due, addDays(today, UPCOMING_DAYS)) <= 0;
}

function kmInHorizon(dueKm: number, odometer: number, soonKm: number): boolean {
  return statusForKm(dueKm, odometer, soonKm) !== 'future';
}

function statusRank(status: DueStatus): number {
  switch (status) {
    case 'overdue':
      return 0;
    case 'dueSoon':
      return 1;
    case 'future':
      return 2;
    default: {
      const _never: never = status;
      return _never;
    }
  }
}

export function buildUpcoming(input: {
  maintenance: readonly Maintenance[];
  documents: readonly VehicleDocument[];
  odometer: number;
  licenseExpiry?: DateOnly;
  registrationExpiry?: DateOnly;
  today?: DateOnly;
  limits?: Pick<ReminderLimits, 'soonDays' | 'soonKm'>;
}): UpcomingItem[] {
  const today = input.today ?? todayDateOnly();
  const { soonDays, soonKm } = input.limits ?? DEFAULT_LIMITS;
  const items: UpcomingItem[] = [];

  for (const row of activeMaintenanceDueRecords(input.maintenance)) {
    const dated = !!row.dueDate && dateInHorizon(row.dueDate, today);
    const byKm = row.dueKm != null && kmInHorizon(row.dueKm, input.odometer, soonKm);
    if (!dated && !byKm) {
      continue;
    }
    let status: DueStatus = 'future';
    if (row.dueDate) {
      status = statusForDate(row.dueDate, today, soonDays);
    }
    if (row.dueKm != null) {
      const km = statusForKm(row.dueKm, input.odometer, soonKm);
      status = row.dueDate ? worseStatus(status, km) : km;
    }
    items.push({
      id: `maint-${row.id}`,
      route: '/maintenance',
      status,
      dueDate: row.dueDate,
      dueKm: row.dueKm,
      kmOnly: !row.dueDate,
      maintenanceId: row.id,
    });
  }

  const kinds = new Set(input.documents.map((doc) => doc.kind));
  for (const doc of input.documents) {
    if (!dateInHorizon(doc.expiryDate, today)) {
      continue;
    }
    items.push({
      id: `doc-${doc.id}`,
      route: '/vault',
      status: statusForDate(doc.expiryDate, today, soonDays),
      dueDate: doc.expiryDate,
      kmOnly: false,
      docKind: doc.kind,
      docLabel: doc.label,
      ...(doc.yearly ? { yearly: true as const } : {}),
    });
  }

  const carDocs: { kind: 'license' | 'registration'; expiry?: DateOnly }[] = [
    { kind: 'license', expiry: input.licenseExpiry },
    { kind: 'registration', expiry: input.registrationExpiry },
  ];
  for (const paper of carDocs) {
    if (!paper.expiry || kinds.has(paper.kind) || !dateInHorizon(paper.expiry, today)) {
      continue;
    }
    items.push({
      id: `car-${paper.kind}`,
      route: '/vault',
      status: statusForDate(paper.expiry, today, soonDays),
      dueDate: paper.expiry,
      kmOnly: false,
      docKind: paper.kind,
    });
  }

  return items.sort((a, b) => {
    const rank = statusRank(a.status) - statusRank(b.status);
    if (rank !== 0) {
      return rank;
    }
    if (a.kmOnly !== b.kmOnly) {
      return a.kmOnly ? 1 : -1;
    }
    if (a.dueDate && b.dueDate) {
      const byDate = compareDateOnly(a.dueDate, b.dueDate);
      if (byDate !== 0) {
        return byDate;
      }
    }
    if (a.dueKm != null && b.dueKm != null && a.dueKm !== b.dueKm) {
      return a.dueKm - b.dueKm;
    }
    return a.id.localeCompare(b.id);
  });
}

export type UpcomingT = (key: string, params?: Record<string, number>) => string;

export function upcomingTitle(
  item: UpcomingItem,
  maintenance: readonly Maintenance[],
  catalog: readonly NamedPart[],
  t: UpcomingT,
): string {
  if (item.maintenanceId) {
    const row = maintenance.find((m) => m.id === item.maintenanceId);
    if (row) {
      return maintenanceRecordLabel(row, catalog, t);
    }
  }
  if (item.docKind) {
    return upcomingDocTitle(item.docKind, item.docLabel, t);
  }
  return '';
}

export function upcomingDocTitle(
  kind: VehicleDocKind,
  label: string | undefined,
  t: UpcomingT,
): string {
  switch (kind) {
    case 'license':
      return t('vault.kind.license');
    case 'registration':
      return t('vault.kind.registration');
    case 'insurance':
      return t('vault.kind.insurance');
    case 'inspection':
      return t('vault.kind.inspection');
    case 'other':
      return label?.trim() || t('vault.kind.other');
    default: {
      const _never: never = kind;
      return _never;
    }
  }
}

export function upcomingMeta(item: UpcomingItem, formatDate: (day: DateOnly) => string): string {
  return item.dueDate ? formatDate(item.dueDate) : '';
}

export function upcomingStatusLabel(item: UpcomingItem, odometer: number, t: UpcomingT): string {
  if (item.dueDate) {
    const days = daysUntilExpiry(item.dueDate);
    if (days === 0) {
      return t(item.yearly ? 'vault.today' : 'vault.dueToday');
    }
    const n = Math.abs(days);
    return days < 0 ? t('vault.daysOver', { days: n }) : t('vault.daysLeft', { days: n });
  }
  return upcomingKmLabel(item, odometer, t);
}

/** Km side of a due item — shown beside the day count when both exist. */
export function upcomingKmLabel(item: UpcomingItem, odometer: number, t: UpcomingT): string {
  if (item.dueKm == null) {
    return '';
  }
  const left = item.dueKm - odometer;
  const n = Math.abs(left);
  return left < 0 ? t('home.kmOver', { km: n }) : t('home.kmLeft', { km: n });
                 }
