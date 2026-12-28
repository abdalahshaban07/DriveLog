import { describe, expect, it } from 'vitest';
import { inActivePeriod, newOpenPeriod, periodTotals } from './expense-period';
import { fuelBoard, fuelDashboardMetrics, sparklineGeometry } from './fuel-dashboard';
import type { Breakdown, FillUp, Maintenance, OtherExpense } from './models';

describe('expense-period', () => {

  it('sums category totals inside the period only', () => {
    const period = newOpenPeriod('c1', '2026-06-01');
    const fills: FillUp[] = [
      {
        id: 'f1',
        carId: 'c1',
        odometer: 1,
        liters: 40,
        cost: 100,
        date: '2026-06-10',
        createdAt: 'a',
        updatedAt: 'a',
      },
      {
        id: 'f2',
        carId: 'c1',
        odometer: 2,
        liters: 40,
        cost: 50,
        date: '2026-05-01',
        createdAt: 'a',
        updatedAt: 'a',
      },
    ];
    const maint: Maintenance[] = [
      {
        id: 'm1',
        carId: 'c1',
        type: 'oil',
        odometer: 1,
        cost: 200,
        date: '2026-06-15',
        createdAt: 'a',
        updatedAt: 'a',
      },
    ];
    const br: Breakdown[] = [
      {
        id: 'b1',
        carId: 'c1',
        symptom: 'noise',
        repairCost: 300,
        odometer: 1,
        date: '2026-06-20',
        category: 'mechanical',
        createdAt: 'a',
        updatedAt: 'a',
      },
    ];
    const other: OtherExpense[] = [
      {
        id: 'o1',
        carId: 'c1',
        label: 'wash',
        amount: 40,
        date: '2026-06-21',
        createdAt: 'a',
        updatedAt: 'a',
      },
    ];
    expect(inActivePeriod('2026-05-01', period)).toBe(false);
    const t = periodTotals(period, fills, maint, br, other);
    expect(t.fuel).toBe(100);
    expect(t.maintenance).toBe(200);
    expect(t.breakdowns).toBe(300);
    expect(t.other).toBe(40);
    expect(t.total).toBe(640);
  });
});

describe('fuel-dashboard', () => {
  it('computes last-segment metrics from two fills', () => {
    const fills: FillUp[] = [
      {
        id: 'a',
        odometer: 10000,
        liters: 50,
        cost: 70,
        date: '2026-01-01',
        createdAt: 'a',
        updatedAt: 'a',
      },
      {
        id: 'b',
        odometer: 10500,
        liters: 45,
        cost: 65,
        date: '2026-01-10',
        createdAt: 'b',
        updatedAt: 'b',
      },
    ];
    const m = fuelDashboardMetrics(fills);
    expect(m.recentL100).toBe(9);
    expect(m.costPerKm).toBeCloseTo(0.13, 2);
    expect(m.recentKmPerL).toBeCloseTo(100 / 9, 5);
  });

  it('builds a month ledger and a real average from per-fill distance', () => {
    const now = new Date(2026, 9, 3);
    const fills: FillUp[] = [
      {
        id: 'a',
        odometer: 1000,
        distanceKm: 400,
        liters: 40,
        cost: 800,
        fuelGrade: 'gasoline92',
        date: '2026-09-02',
        createdAt: 'a',
        updatedAt: 'a',
      },
      {
        id: 'b',
        odometer: 1500,
        distanceKm: 500,
        liters: 40,
        cost: 900,
        fuelGrade: 'gasoline95',
        date: '2026-10-02',
        createdAt: 'b',
        updatedAt: 'b',
      },
    ];
    const board = fuelBoard(fills, 'all', now);
    expect(board.monthSpend).toBe(900);
    expect(board.monthLiters).toBe(40);
    expect(board.monthKm).toBe(500);
    expect(board.monthCount).toBe(1);
    expect(board.previousSpend).toBe(800);
    expect(board.deltaPct).toBeCloseTo(12.5, 5);
    expect(board.recentL100).toBeCloseTo((80 / 900) * 100, 5);
    expect(board.overallL100).toBeCloseTo((80 / 900) * 100, 5);
    expect(board.series).toEqual([10, board.recentL100]);
    expect(board.l100ByFillId.get('b')).toBe(board.recentL100);
    expect(fuelBoard(fills, 'gasoline95', now).monthCount).toBe(1);
    expect(fuelBoard(fills, 'gasoline92', now).monthSpend).toBe(0);

    const flat = sparklineGeometry([8, 8]);
    const rising = sparklineGeometry([8, 10]);
    expect(flat).not.toBeNull();
    expect(rising).not.toBeNull();
    expect(flat!.y).toBeGreaterThan(rising!.y);
    expect(flat!.referenceY).toBeNull();
    expect(sparklineGeometry([8])).toBeNull();
    // 13.9 against 14.1 is noise: it must not climb the whole box.
    const calm = sparklineGeometry([13.9, 14.1])!;
    expect(Math.abs(calm.y - flat!.y)).toBeLessThan(3);
    const marked = sparklineGeometry([8, 10], 100, 40, 12);
    expect(marked!.referenceY).toBeLessThan(marked!.y);
  });
});
