import { describe, expect, it } from 'vitest';
import {
  computeEconomySegments,
  efficiencyBelowBaseline,
  recentEconomy,
  runningEconomy,
  tankEconomyVsAvg,
} from './economy';
import { fuelBoard } from './fuel-dashboard';
import { fuelGlimpse } from './fuel-glimpse';
import type { FillUp } from './models';

/** Fills given as [km driven, liters], two weeks apart. */
function log(...trips: [km: number, liters: number][]): FillUp[] {
  let odometer = 10_000;
  return trips.map(([km, liters], i) => {
    odometer += km;
    const date = new Date(Date.UTC(2026, 0, 1 + i * 14)).toISOString().slice(0, 10);
    const stamp = `${date}T10:00:00.000Z`;
    return {
      id: `f${i}`,
      odometer,
      distanceKm: km,
      liters,
      cost: liters * 20,
      date,
      createdAt: stamp,
      updatedAt: stamp,
    };
  });
}

const times = (n: number, km: number, liters: number): [number, number][] =>
  Array.from({ length: n }, () => [km, liters]);

const recent = (fills: FillUp[]) => recentEconomy(computeEconomySegments(fills));

describe('consumption is an average of the last few fills', () => {
  it('does not turn a small top-up into a tiny consumption', () => {
    const fills = log(...times(8, 250, 35), [250, 10]);
    // The top-up alone reads 4 L/100 km. (4 × 35 + 10) L over 1250 km is 12.
    expect(recent(fills)!.l100).toBeCloseTo(12, 6);
    expect(recent(fills)!.costPerKm).toBeCloseTo(2.4, 6);
    expect(recent(fills)!.fills).toBe(5);
    // Filling what was missing brings the average back to 14.
    expect(recent(log(...times(8, 250, 35), [250, 10], [250, 60]))!.l100).toBeCloseTo(14, 6);
  });

  it('averages what there is while the log is short', () => {
    expect(recent([])).toBeNull();
    expect(recent(log([250, 35]))).toMatchObject({ fills: 1 });
    expect(recent(log([100, 10], [300, 10]))!.l100).toBeCloseTo(5, 6);
  });

  it('gives rows, sparkline and headline the same number', () => {
    const fills = log(...times(8, 250, 35), [250, 10]);
    const board = fuelBoard(fills);
    expect(board.recentL100).toBeCloseTo(12, 6);
    expect(board.series.at(-1)).toBe(board.recentL100);
    expect(board.l100ByFillId.get('f8')).toBe(board.recentL100);
    expect(board.recentFills).toBe(5);
    expect(runningEconomy(computeEconomySegments(fills)).map((p) => p.endId)).toHaveLength(9);
  });
});

describe('recent use against usual', () => {
  it('says nothing after one small top-up, nor after the fill that makes up for it', () => {
    const topUp = log(...times(8, 250, 35), [250, 10]);
    expect(tankEconomyVsAvg(topUp)).toBeNull();
    expect(fuelBoard(topUp).economyDeltaPct).toBeNull();
    expect(fuelGlimpse(topUp)?.kind).not.toBe('consumption');

    const after = log(...times(8, 250, 35), [250, 10], [250, 60]);
    expect(tankEconomyVsAvg(after)?.direction).toBe('flat');
  });

  it('reports a rise once the fills agree on it', () => {
    const usual = times(8, 250, 35);
    expect(tankEconomyVsAvg(log(...usual, [250, 45]))).toBeNull();

    const fills = log(...usual, ...times(5, 250, 45));
    const vs = tankEconomyVsAvg(fills)!;
    expect(vs.direction).toBe('worse');
    expect(vs.currentL100).toBeCloseTo(18, 6);
    expect(vs.baselineL100).toBeCloseTo(14, 6);
    expect(vs.count).toBe(5);
    expect(efficiencyBelowBaseline(fills)!.pctWorse).toBeCloseTo((4 / 14) * 100, 6);
  });

  it('waits for three fills on each side', () => {
    expect(tankEconomyVsAvg(log(...times(5, 250, 35)))).toBeNull();
    expect(tankEconomyVsAvg(log(...times(6, 250, 35)))?.direction).toBe('flat');
  });
});
