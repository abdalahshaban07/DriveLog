import { describe, expect, it } from 'vitest';
import { computeDistanceSegments, computeEconomySegments, fuelBillWhy } from './economy';
import { fuelBoard } from './fuel-dashboard';
import { estimateFuelRange } from './fuel-range';
import { lastFillUnitPriceFromHistory, lastFillWasGas, lastFuelGrade } from './fill-up-cost';
import { unitPriceTrend } from './insights';
import { buildMonthShare } from './month-share';
import type { Car, FillUp, FuelGrade } from './models';

let n = 0;
function fill(odometer: number, liters: number, cost: number, fuelGrade: FuelGrade, date = '2026-03-10'): FillUp {
  n += 1;
  return {
    id: `f${odometer}`,
    odometer,
    liters,
    cost,
    unitPrice: cost / liters,
    fuelGrade,
    date,
    createdAt: `${date}T08:00:00.${String(n).padStart(3, '0')}Z`,
    updatedAt: `${date}T08:00:00.000Z`,
  };
}

/** Petrol, petrol, gas, gas, petrol: every stretch is 100 km. */
const both = [
  fill(1000, 10, 240, 'gasoline92', '2026-03-01'),
  fill(1100, 10, 240, 'gasoline92', '2026-03-02'),
  fill(1200, 12, 120, 'cng', '2026-03-03'),
  fill(1300, 9, 90, 'cng', '2026-03-04'),
  fill(1400, 8, 192, 'gasoline92', '2026-03-05'),
];
const now = new Date(2026, 2, 20);

describe('a car on petrol and natural gas', () => {
  it('measures each fuel only between two fills of its own', () => {
    expect(computeEconomySegments(both).map((s) => s.endId)).toEqual(['f1100']);
    expect(computeEconomySegments(both, true).map((s) => s.endId)).toEqual(['f1300']);
    expect(computeDistanceSegments(both)).toHaveLength(4);
  });

  it('counts all the money and km, and keeps liters and cubic meters apart', () => {
    const board = fuelBoard(both, 'all', now);
    expect(board.monthSpend).toBe(882);
    expect(board.monthLiters).toBe(28);
    expect(board.monthGas).toBe(21);
    expect(board.gas).toBe(false);
    expect(board.recentL100).toBeCloseTo(10, 10);
    expect(board.costPerKm).toBeCloseTo((240 + 120 + 90 + 192) / 400, 10);
    expect(board.l100ByFillId.get('f1300')).toBeCloseTo(9, 10);
    expect(buildMonthShare(both, [], [], [], now).liters).toBe(28);
  });

  it('shows cubic meters when gas is asked for, or is all there is', () => {
    expect(fuelBoard(both, 'cng', now)).toMatchObject({ gas: true, monthGas: 21, monthLiters: 0 });
    const only = both.filter((f) => f.fuelGrade === 'cng');
    const board = fuelBoard(only, 'all', now);
    expect(board.gas).toBe(true);
    expect(board.recentL100).toBeCloseTo(9, 10);
  });

  it('says nothing it cannot know: range left, or why the bill moved', () => {
    const car = { id: 'c', tankCapacityLiters: 40, currentOdometer: 1450 } as Car;
    expect(estimateFuelRange(car, both)).toBeNull();
    const petrol = [
      fill(100, 10, 200, 'gasoline92', '2026-02-01'),
      fill(200, 10, 200, 'gasoline92', '2026-02-10'),
      fill(300, 10, 300, 'gasoline92', '2026-03-01'),
      fill(400, 10, 300, 'gasoline92', '2026-03-10'),
    ];
    expect(fuelBillWhy(petrol, now)).not.toBeNull();
    expect(fuelBillWhy([...petrol, fill(500, 9, 90, 'cng', '2026-03-12')], now)).toBeNull();
  });

  it('remembers a price for each fuel', () => {
    expect(lastFillUnitPriceFromHistory(both)).toBe(24);
    expect(lastFillUnitPriceFromHistory(both, true)).toBe(10);
    expect(lastFuelGrade(both)).toBe('gasoline92');
    expect(lastFillWasGas(both)).toBe(false);
    expect(lastFillWasGas(both.slice(0, 4))).toBe(true);
    expect(unitPriceTrend(both, { from: '2026-03-01', to: '2026-03-31' } as never).map((p) => p.value)).toEqual([24, 24, 24]);
  });
});
