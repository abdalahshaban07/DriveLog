import type { Car } from './models';

/** Round odometer km for display priming and persistence (no float artifacts). */
export function roundOdometerKm(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value);
}

/** Integer string for odometer inputs; empty when value is missing. */
export function odometerInputValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '';
  }
  return String(roundOdometerKm(value));
}

export type OdometerSource = 'manual' | 'records';

export interface OdometerRecord {
  odometer: number;
  updatedAt: string;
}

export interface ResolvedOdometer {
  km: number;
  source: OdometerSource;
  setAt?: string;
}

/**
 * Which reading the app should trust for the current odometer.
 * Records raise it on their own, but a manual correction wins until a record with an
 * equal or higher reading is written after that correction.
 */
export function resolveOdometer(
  car: Pick<Car, 'initialOdometer' | 'currentOdometer' | 'odometerSource' | 'odometerSetAt'>,
  records: readonly OdometerRecord[],
): ResolvedOdometer {
  let highest = Number.isFinite(car.initialOdometer) ? car.initialOdometer : 0;
  for (const row of records) {
    if (Number.isFinite(row.odometer) && row.odometer > highest) {
      highest = row.odometer;
    }
  }
  const km = roundOdometerKm(highest);
  const manualAt = car.odometerSource === 'manual' ? car.odometerSetAt : undefined;
  if (!manualAt) {
    return { km, source: 'records' };
  }
  const superseded = records.some(
    (row) => row.odometer >= car.currentOdometer && row.updatedAt > manualAt,
  );
  if (superseded) {
    return { km, source: 'records' };
  }
  return { km: roundOdometerKm(car.currentOdometer), source: 'manual', setAt: manualAt };
}
