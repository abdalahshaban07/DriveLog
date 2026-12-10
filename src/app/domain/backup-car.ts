import type { BackupFile, Car } from './models';

/**
 * A backup can hold more than one vehicle; DriveLog drives one car at a time.
 * Importing used to keep the active car but every table's rows, so the other
 * car's fill-ups landed in this car's log as orphans. Rows are now filtered to
 * the imported car, and the ones left out are counted and offered as their own
 * file instead of disappearing.
 */
const CAR_SCOPED = [
  'fillUps',
  'maintenance',
  'maintenanceRevisions',
  'expensePeriods',
  'breakdowns',
  'otherExpenses',
  'milestones',
  'parts',
  'partOverrides',
  'healthNotificationState',
  'vehicleDocuments',
  'preTripChecks',
  'chargeSessions',
] as const;

export type OtherCar = { id: string; name: string; rows: number };

export type ImportPlan = {
  /** The backup reduced to one vehicle, ready to write. */
  backup: BackupFile;
  car: Car | null;
  /** Rows dropped because they belong to another vehicle. */
  skippedRows: number;
  otherCars: OtherCar[];
};

function carIdOf(row: unknown): string | undefined {
  if (!row || typeof row !== 'object') {
    return undefined;
  }
  const id = (row as { carId?: unknown }).carId;
  return typeof id === 'string' && id ? id : undefined;
}

function carsOf(backup: BackupFile): Car[] {
  return backup.cars?.length ? backup.cars : backup.car ? [backup.car] : [];
}

/**
 * Pick the vehicle to import (the active one, or the first) and keep only its
 * rows. Rows with no `carId` come from single-car backups and belong to it.
 */
export function planImport(backup: BackupFile, preferCarId?: string): ImportPlan {
  const cars = carsOf(backup);
  const wanted = preferCarId ?? backup.settings.activeCarId;
  const car = cars.find((c) => c.id === wanted) ?? cars[0] ?? null;
  const kept = car?.id;
  // Older backups have no per-row `carId`; those rows belong to the backup's own
  // active vehicle, not to every vehicle in the file.
  const legacyOwner = backup.settings.activeCarId;
  const counts = new Map<string, number>();
  const scoped: Record<string, unknown> = { ...backup };
  for (const field of CAR_SCOPED) {
    const rows = backup[field] as unknown[] | undefined;
    if (!Array.isArray(rows)) {
      continue;
    }
    const keep: unknown[] = [];
    for (const row of rows) {
      const owner = carIdOf(row) ?? legacyOwner ?? kept;
      if (owner === kept) {
        keep.push(row);
      } else {
        counts.set(owner, (counts.get(owner) ?? 0) + 1);
      }
    }
    scoped[field] = keep;
  }
  const otherCars: OtherCar[] = [...counts].map(([id, rows]) => ({
    id,
    name: cars.find((c) => c.id === id)?.nickname || id,
    rows,
  }));
  return {
    backup: {
      ...(scoped as unknown as BackupFile),
      car,
      cars: car ? [car] : [],
      settings: car ? { ...backup.settings, activeCarId: car.id } : backup.settings,
    },
    car,
    skippedRows: otherCars.reduce((sum, other) => sum + other.rows, 0),
    otherCars,
  };
}

/** One vehicle's rows as a backup file the user can import later. */
export function backupForCar(backup: BackupFile, carId: string): BackupFile {
  return planImport(backup, carId).backup;
}
