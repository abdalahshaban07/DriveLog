import { describe, expect, it } from 'vitest';
import { backupForCar, planImport } from './backup-car';
import type { BackupFile } from './models';

const car = (id: string, nickname: string) => ({ id, nickname }) as never;

const backup = {
  version: 9,
  exportedAt: '2026-12-10T00:00:00.000Z',
  car: null,
  cars: [car('car-a', 'الكورولا'), car('car-b', 'النوبيرا')],
  settings: { activeCarId: 'car-a', language: 'ar' },
  fillUps: [
    { id: 'f1', carId: 'car-a', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: 'f2', carId: 'car-a', updatedAt: '2026-12-02T00:00:00.000Z' },
    { id: 'f3', carId: 'car-b', updatedAt: '2026-12-03T00:00:00.000Z' },
    { id: 'f4', updatedAt: '2026-12-04T00:00:00.000Z' },
  ],
  maintenance: [
    { id: 'm1', carId: 'car-b', updatedAt: '2026-12-05T00:00:00.000Z' },
    { id: 'm2', carId: 'car-a', updatedAt: '2026-12-06T00:00:00.000Z' },
  ],
} as unknown as BackupFile;

describe('importing a multi-car backup', () => {
  it('keeps the active vehicle and only its rows', () => {
    const plan = planImport(backup);
    expect(plan.car?.id).toBe('car-a');
    expect(plan.backup.cars?.map((c) => c.id)).toEqual(['car-a']);
    expect(plan.backup.settings.activeCarId).toBe('car-a');
    expect(plan.backup.fillUps.map((f) => f.id)).toEqual(['f1', 'f2', 'f4']);
    expect(plan.backup.maintenance.map((m) => m.id)).toEqual(['m2']);
  });

  it('counts the rows it left out, per vehicle, instead of dropping them quietly', () => {
    const plan = planImport(backup);
    expect(plan.skippedRows).toBe(2);
    expect(plan.otherCars).toEqual([{ id: 'car-b', name: 'النوبيرا', rows: 2 }]);
  });

  it('hands the other vehicle its own file with the right active car', () => {
    const other = backupForCar(backup, 'car-b');
    expect(other.car?.id).toBe('car-b');
    expect(other.settings.activeCarId).toBe('car-b');
    // f4 has no carId: it belongs to the backup's active vehicle, not to car-b.
    expect(other.fillUps.map((f) => f.id)).toEqual(['f3']);
    expect(other.maintenance.map((m) => m.id)).toEqual(['m1']);
  });

  it('leaves a single-car backup untouched', () => {
    const single = {
      ...backup,
      cars: [car('car-a', 'الكورولا')],
      fillUps: [backup.fillUps[0]!, backup.fillUps[3]!],
      maintenance: [backup.maintenance[1]!],
    };
    const plan = planImport(single as BackupFile);
    expect(plan.skippedRows).toBe(0);
    expect(plan.otherCars).toEqual([]);
    expect(plan.backup.fillUps.map((f) => f.id)).toEqual(['f1', 'f4']);
  });
});
