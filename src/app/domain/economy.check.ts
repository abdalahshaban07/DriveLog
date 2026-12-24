import { computeEconomySegments, knownOdometer, overallLitersPer100Km } from './economy';
import type { FillUp } from './models';

function assert(cond: boolean, message: string): void {
  if (!cond) {
    throw new Error(message);
  }
}

/** Runnable self-check for core economy rules. */
export function runEconomySelfCheck(): void {
  const base = (
    partial: Partial<FillUp> &
      Pick<FillUp, 'id' | 'odometer' | 'liters' | 'cost'>,
  ): FillUp => ({
    date: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  });

  const fillUps: FillUp[] = [
    base({ id: 'a', odometer: 10000, liters: 50, cost: 70 }),
    base({ id: 'b', odometer: 10250, liters: 20, cost: 30 }),
    base({ id: 'c', odometer: 10500, liters: 45, cost: 65 }),
  ];

  // Distance comes from odometer gaps only; every fill is its own point.
  const latest = computeEconomySegments(fillUps).at(-1);
  assert(!!latest, 'expected a segment');
  assert(latest!.distanceKm === 250, `distance ${latest!.distanceKm}`);
  assert(latest!.litersPer100Km === 18, `L/100km ${latest!.litersPer100Km}`);
  assert(latest!.totalCost === 65, `totalCost ${latest!.totalCost}`);
  assert(latest!.costPerKm === 0.26, `cost/km ${latest!.costPerKm}`);

  assert(computeEconomySegments([fillUps[0]!]).length === 0, 'one fill, no distance → none');
  assert(computeEconomySegments([]).length === 0, 'empty → none');
  // 20 L over 250 km and 45 L over 250 km: 65 L over 500 km.
  assert(overallLitersPer100Km(fillUps) === 13, `overall ${overallLitersPer100Km(fillUps)}`);

  const twoSeg = [
    ...fillUps,
    base({ id: 'd', odometer: 10900, liters: 40, cost: 50 }),
  ];
  const overall = overallLitersPer100Km(twoSeg);
  assert(overall === (105 / 900) * 100, `overall ${overall}`);
  const last = computeEconomySegments(twoSeg).at(-1);
  assert(last!.litersPer100Km === 10, `latest ${last!.litersPer100Km}`);

  // Equal odometers: distance 0 → skipped
  const equal = computeEconomySegments([
    base({ id: 'x', odometer: 200, liters: 10, cost: 10 }),
    base({ id: 'y', odometer: 200, liters: 10, cost: 10 }),
  ]);
  assert(equal.length === 0, 'zero distance skipped');

  assert(knownOdometer(100, fillUps, []) === 10500, 'known odo');
}
