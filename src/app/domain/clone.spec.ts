import { describe, expect, it } from 'vitest';
import {
  activePeriod,
  inActivePeriod,
  newOpenPeriod,
  periodTotals,
  startNewPeriod,
} from './expense-period';
import { buildExpenseLedger, ledgerCategoryTotals } from './expense-ledger';
import { fuelBoard, fuelDashboardMetrics, sparklineGeometry } from './fuel-dashboard';
import {
  addMilestoneAfter,
  completeTask,
  nextTargetKm,
  seedMilestone,
  taskKmRemaining,
} from './milestones';
import type { Breakdown, FillUp, Maintenance, OtherExpense } from './models';

describe('expense-period', () => {
  it('tracks one open period per car and rolls over', () => {
    const open = newOpenPeriod('c1', '2026-01-01');
    expect(activePeriod([open], 'c1')?.id).toBe(open.id);
    const rolled = startNewPeriod([open], 'c1', '2026-02-01');
    // endDate is a day inside the period, so the old one stops the day before.
    expect(rolled.find((p) => p.id === open.id)?.endDate).toBe('2026-01-31');
    expect(activePeriod(rolled, 'c1')?.startDate).toBe('2026-02-01');
  });

  it('never puts the rollover day in both periods', () => {
    const open = newOpenPeriod('c1', '2026-01-01');
    const rolled = startNewPeriod([open], 'c1', '2026-02-01');
    const closed = rolled.find((p) => p.id === open.id)!;
    const current = activePeriod(rolled, 'c1')!;
    const boundary: FillUp[] = [
      {
        id: 'f1',
        carId: 'c1',
        odometer: 1,
        liters: 40,
        cost: 100,
        date: '2026-02-01',
        createdAt: 'a',
        updatedAt: 'a',
      },
    ];
    expect(inActivePeriod('2026-02-01', closed)).toBe(false);
    expect(inActivePeriod('2026-02-01', current)).toBe(true);
    const counted =
      periodTotals(closed, boundary, [], [], []).fuel +
      periodTotals(current, boundary, [], [], []).fuel;
    expect(counted).toBe(100);
  });

  it('clamps a close date that would overlap the new period', () => {
    const open = newOpenPeriod('c1', '2026-01-01');
    const rolled = startNewPeriod([open], 'c1', '2026-02-01', '2026-02-01');
    expect(rolled.find((p) => p.id === open.id)?.endDate).toBe('2026-01-31');
  });

  it('allows custom close date separate from new start', () => {
    const open = newOpenPeriod('c1', '2026-01-01');
    const rolled = startNewPeriod([open], 'c1', '2026-03-01', '2026-02-15');
    expect(rolled.find((p) => p.id === open.id)?.endDate).toBe('2026-02-15');
    expect(activePeriod(rolled, 'c1')?.startDate).toBe('2026-03-01');
  });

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

describe('expense-ledger', () => {
  it('merges and sorts ledger rows', () => {
    const rows = buildExpenseLedger({
      fills: [
        {
          id: 'f1',
          odometer: 1,
          liters: 10,
          cost: 80,
          date: '2026-06-02',
          placeLabel: 'Station',
          createdAt: '2026-06-02T10:00:00.000Z',
          updatedAt: 'a',
        },
      ],
      maintenance: [],
      breakdowns: [
        {
          id: 'b1',
          carId: 'c',
          symptom: 'Click',
          repairCost: 50,
          odometer: 1,
          date: '2026-06-03',
          category: 'electrical',
          createdAt: '2026-06-03T10:00:00.000Z',
          updatedAt: 'a',
        },
      ],
      other: [],
    });
    expect(rows[0]?.category).toBe('breakdown');
    expect(ledgerCategoryTotals(rows).total).toBe(130);
  });
});

describe('milestones', () => {
  it('seeds next 10k target and completes tasks', () => {
    expect(nextTargetKm(168_420)).toBe(170_000);
    const m = seedMilestone('c1', 168_420);
    expect(m.targetKm).toBe(170_000);
    expect(taskKmRemaining(m.tasks[0]!, m, 168_420)).toBe(1580);
    const done = completeTask(m, m.tasks[0]!.id, 'maint-1', 170_000);
    expect(done.tasks[0]?.maintenanceId).toBe('maint-1');
    const next = addMilestoneAfter('c1', [done], 170_000);
    expect(next.targetKm).toBe(180_000);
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
