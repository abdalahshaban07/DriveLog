import { describe, expect, it } from 'vitest';
import {
  evaluateAffordability,
  fuelSpendTrend,
  historicalMonthlyMaintenanceAverage,
} from './budget-engine';
import { buildDueItems } from './dues';
import { fuelDashboardMetrics } from './fuel-dashboard';
import { calcIntervalStatus } from './maintenance-calc';
import { healthScore } from './vehicle-health';
import type { FillUp, Maintenance, Settings } from './models';

let seq = 0;
function fill(over: Partial<FillUp>): FillUp {
  seq += 1;
  return {
    id: `f${seq}`,
    odometer: 0,
    liters: 0,
    cost: 0,
    date: '2026-01-01',
    fuelGrade: 'gasoline95',
    currency: 'EGP',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    ...over,
  } as FillUp;
}

function maint(over: Partial<Maintenance>): Maintenance {
  seq += 1;
  return {
    id: `m${seq}`,
    type: 'oil',
    odometer: 0,
    date: '2026-01-01',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    ...over,
  } as Maintenance;
}

describe('calculation regressions', () => {
  it('keeps the grade filter from halving the L/100', () => {
    // 40 L every 400 km, alternating 95 / 92 / 95.
    const rows = [
      fill({ odometer: 1000, liters: 40, cost: 480, date: '2026-11-01', fuelGrade: 'gasoline95' }),
      fill({ odometer: 1400, liters: 40, cost: 480, date: '2026-11-10', fuelGrade: 'gasoline92' }),
      fill({ odometer: 1800, liters: 40, cost: 480, date: '2026-11-20', fuelGrade: 'gasoline95' }),
    ];
    const now = new Date('2026-12-10T12:00:00');
    const all = fuelDashboardMetrics(rows, 'all', now);
    expect(all.recentL100).toBeCloseTo(10, 6);
    expect(all.costPerKm).toBeCloseTo(1.2, 6);

    const only95 = fuelDashboardMetrics(rows, 'gasoline95', now);
    // Before the fix this read 5 L/100 and 0.6 EGP/km: the gap between the two
    // 95 fills includes the 400 km burned on 92.
    expect(only95.recentL100).toBeCloseTo(10, 6);
    expect(only95.costPerKm).toBeCloseTo(1.2, 6);
    expect(only95.overallKmPerL).toBeCloseTo(10, 6);
  });

  it('does not leak the current month into the previous-months average', () => {
    const rows = [
      fill({ date: '2025-12-10', cost: 100 }),
      fill({ date: '2026-01-10', cost: 100 }),
      fill({ date: '2026-02-10', cost: 100 }),
      fill({ date: '2026-03-10', cost: 150 }),
    ];
    // 31 Mar used to shift back to 3 Mar, so March itself sat in the average.
    expect(fuelSpendTrend(rows, '2026-03-31')).toEqual({ risePct: 50 });
    expect(fuelSpendTrend(rows, '2026-03-30')).toEqual({ risePct: 50 });
    expect(fuelSpendTrend(rows, '2026-03-28')).toEqual({ risePct: 50 });
  });

  it('counts a maintenance row dated on the last day of a short month', () => {
    const car = { id: 'c1', createdAt: '2026-02-01T10:00:00.000Z' } as never;
    const rows = [maint({ date: '2026-02-28', cost: 1000 })];
    // Window used to start 3 Mar, dropping the 28 Feb row and reporting 0.
    expect(historicalMonthlyMaintenanceAverage(car, rows, 'EGP', '2026-03-31')).toBe(500);
    expect(historicalMonthlyMaintenanceAverage(car, rows, 'EGP', '2026-03-28')).toBe(500);
  });

  it('says due, not soon, on the clamped due date', () => {
    // 31 Aug + 6 months is 28 Feb; on that day the part is due.
    const due = calcIntervalStatus({
      currentOdometer: 1000,
      today: '2027-02-28',
      months: { lastDate: '2026-08-31', intervalMonths: 6, source: 'MANUFACTURER_RULE' },
    });
    expect(due.status).toBe('due');
    expect(due.remainingMonths).toBe(0);

    const early = calcIntervalStatus({
      currentOdometer: 1000,
      today: '2027-02-01',
      months: { lastDate: '2026-08-31', intervalMonths: 6, source: 'MANUFACTURER_RULE' },
    });
    expect(early.status).toBe('soon');
    expect(early.remainingMonths).toBe(1);
  });

  it('calls it affordable when the reserve covers it and stays above the floor', () => {
    const covered = evaluateAffordability({
      itemCost: 900,
      remainingMonthly: 800,
      reserveBalance: 5000,
      reserveMinimum: 2000,
      knownEligible30: 0,
    });
    expect(covered).toBe('CAN_AFFORD');

    const belowFloor = evaluateAffordability({
      itemCost: 5800,
      remainingMonthly: 800,
      reserveBalance: 5000,
      reserveMinimum: 2000,
      knownEligible30: 0,
    });
    expect(belowFloor).toBe('TIGHT');
  });

  it('keeps an expiry that falls today out of overdue', () => {
    const settings = { remindersEnabled: true } as Settings;
    const today = buildDueItems(settings, [], 1000, '2026-12-10', {
      licenseExpiry: '2026-12-10',
      registrationExpiry: '2026-12-11',
    });
    expect(today.find((i) => i.id === 'license')?.status).toBe('dueSoon');

    const late = buildDueItems(settings, [], 1000, '2026-12-12', {
      licenseExpiry: '2026-12-10',
      registrationExpiry: '2026-12-11',
    });
    expect(late.find((i) => i.id === 'license')?.status).toBe('overdue');
  });

  it('leaves untracked parts out of the health score', () => {
    expect(healthScore(['good', 'unknown', 'good'])).toBe(100);
    expect(healthScore(['good', 'soon'])).toBe(81);
    expect(healthScore(['unknown'])).toBeNull();
  });
});
