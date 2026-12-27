import { describe, expect, it } from 'vitest';
import {
  estimateFuelRange,
  RANGE_LOW_DAYS,
  RANGE_MIN_SPAN_DAYS,
} from './fuel-range';
import type { FillUp } from './models';

const NOW = new Date(2026, 10, 8, 12, 0, 0);

function day(offset: number): string {
  const d = new Date(NOW);
  d.setDate(d.getDate() - offset);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dd}`;
}

let seq = 0;
function fill(over: Partial<FillUp>): FillUp {
  seq += 1;
  return {
    id: `f${seq}`,
    carId: 'c1',
    odometer: 8000,
    liters: 40,
    cost: 560,
    date: day(30),
    createdAt: `${day(30)}T10:00:00.000Z`,
    updatedAt: `${day(30)}T10:00:00.000Z`,
    ...over,
  };
}

/** Two fills 500 km apart: 45 L over the gap → 9 L/100 km. */
function baseFills(): FillUp[] {
  return [
    fill({ odometer: 8000, liters: 40, date: day(30) }),
    fill({ odometer: 8500, liters: 45, date: day(10) }),
  ];
}

const car = { currentOdometer: 8800, tankCapacityLiters: 50 };

describe('estimateFuelRange', () => {
  it('exposes the tuning constants', () => {
    expect(RANGE_MIN_SPAN_DAYS).toBe(14);
    expect(RANGE_LOW_DAYS).toBe(2);
  });

  it('is null without two fills', () => {
    expect(estimateFuelRange(car, [], NOW)).toBeNull();
    expect(estimateFuelRange(car, [fill({})], NOW)).toBeNull();
    // A stored trip distance gives one fill a segment; it is still not a baseline.
    expect(estimateFuelRange(car, [fill({ distanceKm: 480 })], NOW)).toBeNull();
  });

  it('is null with less than two weeks of history', () => {
    const fills = [
      fill({ odometer: 8000, date: day(10) }),
      fill({ odometer: 8500, liters: 45, date: day(2) }),
    ];
    expect(estimateFuelRange(car, fills, NOW)).toBeNull();
  });

  it('is null when the odometer never moved past the first fill', () => {
    expect(
      estimateFuelRange({ ...car, currentOdometer: 8000 }, baseFills(), NOW),
    ).toBeNull();
    expect(
      estimateFuelRange({ ...car, currentOdometer: 7900 }, baseFills(), NOW),
    ).toBeNull();
  });

  it('is null when no fill has liters', () => {
    const fills = baseFills().map((f) => ({ ...f, liters: 0 }));
    expect(estimateFuelRange({ currentOdometer: 9200 }, fills, NOW)).toBeNull();
  });

  it('is null when economy is implausible', () => {
    const fills = [
      fill({ odometer: 8000, date: day(30) }),
      fill({ odometer: 8100, liters: 200, date: day(10) }),
    ];
    expect(estimateFuelRange(car, fills, NOW)).toBeNull();
  });

  it('is null when every fill is in the future', () => {
    const fills = [
      fill({ odometer: 8000, date: day(-5) }),
      fill({ odometer: 8500, liters: 45, date: day(-2) }),
    ];
    expect(estimateFuelRange(car, fills, NOW)).toBeNull();
  });

  it('projects range from average economy and observed pace', () => {
    const est = estimateFuelRange(car, baseFills(), NOW)!;
    expect(est).not.toBeNull();
    expect(est.l100).toBe(9);
    expect(est.capacity).toBe(50);
    expect(est.basedOnDays).toBe(30);
    expect(est.kmPerDay).toBe(26.7);
    // The first 40 L are gone by the second fill, which leaves its own 45 L in the tank.
    // 300 km since then → 27 L used → 18 L left → 200 km.
    expect(est.litersLeft).toBe(18);
    expect(est.tankRatio).toBeCloseTo(0.36, 5);
    expect(est.kmLeft).toBe(200);
    expect(est.daysLeft).toBeCloseTo(7.5, 1);
    expect(est.low).toBe(false);
    expect(est.empty).toBe(false);
  });

  it('never guesses the km since the last fill when no reading is newer, and says so', () => {
    // The odometer stops at the last fill, 10 days ago: 500 km over 20 days is 25 km/day.
    const stalled = { ...car, currentOdometer: 8500 };
    const est = estimateFuelRange(stalled, baseFills(), NOW)!;
    expect(est.atLastFill).toBe(true);
    expect(est.kmPerDay).toBe(25);
    expect(est.basedOnDays).toBe(20);
    // The 45 L of that fill are all still counted: 45 L at 9 L/100 km → 500 km.
    expect(est.litersLeft).toBe(45);
    expect(est.kmLeft).toBe(500);
    // Waiting changes nothing; only a reading does.
    const later = new Date(NOW);
    later.setDate(later.getDate() + 60);
    expect(estimateFuelRange(stalled, baseFills(), later)).toEqual(est);
    expect(estimateFuelRange(car, baseFills(), NOW)!.kmLeft).toBe(200);
  });

  it('speaks about today once the odometer moves past the last fill, or on the day of the fill', () => {
    expect(estimateFuelRange(car, baseFills(), NOW)!.atLastFill).toBe(false);
    const today = [
      fill({ odometer: 8000, date: day(30) }),
      fill({ odometer: 8500, liters: 45, date: day(0) }),
    ];
    expect(estimateFuelRange({ ...car, currentOdometer: 8500 }, today, NOW)!.atLastFill).toBe(false);
  });

  it('raises no low-fuel alarm from days counted off an old fill', () => {
    // 500 km in 16 days at 9 L/100 km, and a 5 L tank: 55 km left, under two days.
    const fills = (offset: number) => [
      fill({ odometer: 8000, liters: 40, date: day(offset + 16) }),
      fill({ odometer: 8500, liters: 45, date: day(offset) }),
    ];
    const small = { currentOdometer: 8500, tankCapacityLiters: 5 };
    const old = estimateFuelRange(small, fills(5), NOW)!;
    expect(old.daysLeft).toBeLessThanOrEqual(RANGE_LOW_DAYS);
    expect(old.atLastFill).toBe(true);
    expect(old.low).toBe(false);
    expect(estimateFuelRange(small, fills(0), NOW)!.low).toBe(true);
  });

  it('adds a top-up to what was left in the tank', () => {
    const fills = [...baseFills(), fill({ odometer: 8800, liters: 10, date: day(0) })];
    const est = estimateFuelRange({ ...car, currentOdometer: 8800 }, fills, NOW)!;
    // 45 L over 500 km then 10 L over 300 km → 55 L / 800 km = 6.875 L/100 km.
    // The second fill tops out at the 50 L capacity, 300 km burn 20.6 L, 10 L go in.
    expect(est.l100).toBe(6.9);
    expect(est.litersLeft).toBe(39.4);
  });

  it('never reads a small top-up as a full tank', () => {
    // 10 L every 100 km, always nearly empty: only the last 10 L can be counted on.
    const fills = Array.from({ length: 8 }, (_, i) =>
      fill({ odometer: 8000 + i * 100, liters: 10, date: day(28 - i * 4) }),
    );
    const est = estimateFuelRange({ ...car, currentOdometer: 8701 }, fills, NOW)!;
    expect(est.litersLeft).toBe(9.9);
    expect(est.tankRatio).toBeLessThan(0.21);
  });

  it('never holds more than the tank does', () => {
    const fills = [
      fill({ odometer: 8000, date: day(30) }),
      fill({ odometer: 8500, liters: 60, date: day(0) }),
    ];
    const est = estimateFuelRange({ ...car, currentOdometer: 8500 }, fills, NOW)!;
    expect(est.litersLeft).toBe(50);
    expect(est.tankRatio).toBe(1);
  });

  it('gives old records that still carry a full-tank mark the same answer', () => {
    const plain = baseFills();
    const marked = plain.map((f) => ({ ...f, tankFull: true }) as FillUp);
    expect(estimateFuelRange(car, marked, NOW)).toEqual(estimateFuelRange(car, plain, NOW));
  });

  it('uses the biggest fill when tank capacity is unset', () => {
    const est = estimateFuelRange({ currentOdometer: 8800 }, baseFills(), NOW)!;
    expect(est.capacity).toBe(45);
    expect(est.litersLeft).toBe(18);
    expect(est.kmLeft).toBe(200);
  });

  it('counts every fill between the first and the last as fuel burned (55 L / 500 km = 11 L/100km)', () => {
    const fills = [...baseFills(), fill({ odometer: 8200, liters: 10, date: day(20) })];
    const est = estimateFuelRange(car, fills, NOW)!;
    expect(est.l100).toBe(11);
    expect(est.litersLeft).toBe(12);
  });

  it('flags low range at two days or less', () => {
    const est = estimateFuelRange({ ...car, currentOdometer: 8940 }, baseFills(), NOW)!;
    expect(est.kmLeft).toBe(60);
    expect(est.daysLeft).toBeLessThanOrEqual(RANGE_LOW_DAYS);
    expect(est.low).toBe(true);
    expect(est.empty).toBe(false);
  });

  it('flags empty when driving burned the whole tank', () => {
    const est = estimateFuelRange({ ...car, currentOdometer: 9200 }, baseFills(), NOW)!;
    expect(est.litersLeft).toBe(0);
    expect(est.kmLeft).toBe(0);
    expect(est.daysLeft).toBe(0);
    expect(est.empty).toBe(true);
    expect(est.low).toBe(true);
  });

  it('nudges at zero km left even when the slow pace says days remain', () => {
    const fills = [
      fill({ odometer: 8000, liters: 40, date: day(2000) }),
      fill({ odometer: 8500, liters: 45, date: day(10) }),
    ];
    const est = estimateFuelRange({ ...car, currentOdometer: 8998 }, fills, NOW)!;
    expect(est.kmLeft).toBe(0);
    expect(est.empty).toBe(true);
    expect(est.daysLeft).toBeGreaterThan(RANGE_LOW_DAYS);
    expect(est.low).toBe(true);
  });

  it('burns nothing when the odometer was rolled back after the last fill', () => {
    const est = estimateFuelRange({ ...car, currentOdometer: 8400 }, baseFills(), NOW)!;
    expect(est.litersLeft).toBe(45);
    expect(est.empty).toBe(false);
    expect(est.atLastFill).toBe(true);
  });

  it('sorts unsorted input by odometer', () => {
    const est = estimateFuelRange(car, [...baseFills()].reverse(), NOW)!;
    expect(est.l100).toBe(9);
    expect(est.kmLeft).toBe(200);
  });
});