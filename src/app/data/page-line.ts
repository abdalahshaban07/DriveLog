import { countryFromCurrency } from '../domain/country';
import { buildDueItems, todayDateOnly } from '../domain/dues';
import { nearOccasion, occasionOn } from '../domain/occasions';
import { reminderLimits } from '../domain/reminder-limits';
import { buildUpcoming, type UpcomingItem } from '../domain/upcoming';
import { dueItemLabel, partDefinitionLabel } from '../domain/part-name';
import { buildHealthItems } from '../domain/vehicle-health';
import {
  pageLineFact,
  pageLineSentence,
  type PageLineBag,
  type PageLineId,
} from '../domain/page-line';
import { remainingMonthlyMaintenanceBudget } from '../domain/budget-engine';
import { vaultExpiryForKind } from '../domain/vehicle-docs';
import type { MsgKey } from '../i18n/en';
import type {
  HealthStatus,
  Maintenance,
  PartDefinition,
  PreTripCheck,
  VehicleDocument,
} from '../domain/models';
import type { Db } from './db';

export function pageLineBag(
  db: Db,
  t: (key: string, params?: Record<string, string | number>) => string,
  report: PageLineReport,
): PageLineBag {
  const car = db.car();
  const settings = db.settings();
  const docs = db.vehicleDocuments();
  const maintenance = db.maintenance();
  const parts = db.catalog();
  const today = todayDateOnly();
  const license = vaultExpiryForKind(docs, 'license') ?? car?.licenseExpiry;
  const registration = vaultExpiryForKind(docs, 'registration') ?? car?.registrationExpiry;
  const limits = reminderLimits(settings);
  return {
    today,
    limits,
    currency: settings.currency,
    fills: db.fillUps(),
    maintenance,
    breakdowns: db.breakdowns(),
    licenseExpiry: license,
    insuranceExpiry: earliestExpiry(docs, 'insurance'),
    tireCheckedOn: latestTireCheck(db.preTripChecks()),
    odometer: car?.currentOdometer ?? 0,
    occasion: occasionOn(settings, 'line') ? occasionLine(today, settings.currency, t) : null,
    dues: car
      ? buildDueItems(
          settings,
          maintenance,
          car.currentOdometer,
          today,
          license ? { ...car, licenseExpiry: license } : car,
        )
      : [],
    upcoming: car
      ? buildUpcoming({
          maintenance,
          documents: docs,
          odometer: car.currentOdometer,
          licenseExpiry: license,
          registrationExpiry: registration,
          today,
          limits,
        }).map((item) => ({
          status: item.status,
          paper: !item.maintenanceId,
          label: upcomingLabel(item, maintenance, parts, t),
          ...(item.dueKm != null ? { remainingKm: item.dueKm - car.currentOdometer } : {}),
          ...(item.dueDate ? { dueDate: item.dueDate } : {}),
        }))
      : [],
    health: car
      ? buildHealthItems({
          car,
          today,
          maintenance,
          customParts: db.parts(),
          overrides: db.partOverrides(),
          settings,
        }).flatMap((item) => {
          const label = partDefinitionLabel(item.part, t).trim();
          if (!label) return [];
          return [
            {
              label,
              urgency: healthUrgency(item.status),
              ...(item.remainingKm != null && Number.isFinite(item.remainingKm)
                ? { remainingKm: item.remainingKm }
                : {}),
              ...(item.dueDate ? { dueDate: item.dueDate } : {}),
            },
          ];
        })
      : [],
    reportFuel: report.fuel,
    reportMaint: report.maintenance,
    reportTotal: report.total,
    budgetRemaining: car
      ? remainingMonthlyMaintenanceBudget(car, maintenance, settings.currency, today)
      : null,
    labelDue: (item) => dueItemLabel(item, maintenance, parts, t),
    labelMaint: (row) => maintLabel(row, parts, t),
    charges: db.chargeSessions(),
    labelGrade: (grade) => t(`fillUp.grade.${grade}`),
  };
}

/**
 * Computed on the device, always. Do not send these to the free AI gateway: it allows one
 * request per 45s per IP, so rewording headlines left the assistant busy when asked.
 */
export function localPageLine(
  page: PageLineId,
  bag: PageLineBag,
  t: (key: MsgKey, params?: Record<string, string | number>) => string,
  lang: 'en' | 'ar',
  turn = 0,
  visit = 0,
): string | null {
  const fact = pageLineFact(page, bag, turn, visit);
  if (!fact) return null;
  const message = pageLineSentence(fact, lang);
  return t(message.key, message.params);
}

function occasionLine(
  today: string,
  currency: string,
  t: (key: string) => string,
): PageLineBag['occasion'] {
  const near = nearOccasion(today, countryFromCurrency(currency));
  if (!near) return null;
  const { id, about } = near.occasion;
  return { id, about, days: near.days, name: t(`occasion.${id}`) };
}

function earliestExpiry(
  docs: readonly VehicleDocument[],
  kind: VehicleDocument['kind'],
): string | undefined {
  const dates = docs
    .filter((d) => d.kind === kind)
    .map((d) => d.expiryDate)
    .sort();
  return dates[0];
}

function latestTireCheck(checks: readonly PreTripCheck[]): string | undefined {
  const dates = checks
    .filter((c) => c.items.tires)
    .map((c) => c.date)
    .sort();
  return dates[dates.length - 1];
}

export type PageLineReport = { fuel: number; maintenance: number; total: number };

function healthUrgency(status: HealthStatus): 'overdue' | 'dueSoon' | 'later' {
  switch (status) {
    case 'critical':
    case 'overdue':
      return 'overdue';
    case 'due':
    case 'inspect':
    case 'soon':
      return 'dueSoon';
    case 'good':
    case 'unknown':
      return 'later';
    default: {
      const _never: never = status;
      return _never;
    }
  }
}

function upcomingLabel(
  item: UpcomingItem,
  maintenance: readonly Maintenance[],
  parts: readonly PartDefinition[],
  t: (key: string) => string,
): string {
  if (item.maintenanceId) {
    const row = maintenance.find((entry) => entry.id === item.maintenanceId);
    if (row) return maintLabel(row, parts, t);
  }
  if (!item.docKind) return '';
  if (item.docKind === 'other') return item.docLabel?.trim() || t('vault.kind.other');
  switch (item.docKind) {
    case 'license':
      return t('vault.kind.license');
    case 'registration':
      return t('vault.kind.registration');
    case 'insurance':
      return t('vault.kind.insurance');
    case 'inspection':
      return t('vault.kind.inspection');
    default: {
      const _never: never = item.docKind;
      return _never;
    }
  }
}

function maintLabel(
  row: Maintenance,
  parts: readonly PartDefinition[],
  t: (key: string) => string,
): string {
  return dueItemLabel(
    { labelKey: `maintenance.type.${row.type}`, maintenanceId: row.id },
    [row],
    parts,
    t,
  );
}
