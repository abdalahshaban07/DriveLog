import { fuelDashboardMetrics } from './fuel-dashboard';
import { isGas } from './fuel-kind';
import type { FillUp } from './models';

export interface TripDue {
  label: string;
  /** Km left before the trip. Zero or less when its time has already come. */
  leftKm: number;
}

export interface TripFuel {
  /** Liters, or cubic meters of gas. */
  amount: number;
  cost: number;
  per100: number;
  unitPrice: number;
  gas: boolean;
}

export interface TripPlan {
  /** What comes due on the way, the nearest first. */
  dues: TripDue[];
  /** Items with a km at all. None means there is nothing to compare the trip with. */
  watched: number;
  /** Null without an average or a price of the user's own. */
  fuel: TripFuel | null;
}

/** A trip of this many km, there and back, from what the car's own records say. */
export function planTrip(
  km: number,
  odometer: number,
  dues: readonly { label: string; dueKm?: number }[],
  fills: readonly FillUp[],
): TripPlan {
  const left = dues
    .flatMap((d) => (d.dueKm != null ? [{ label: d.label, leftKm: d.dueKm - odometer }] : []))
    .sort((a, b) => a.leftKm - b.leftKm);
  return {
    dues: left.filter((d) => d.leftKm <= km),
    watched: left.length,
    fuel: tripFuel(km, fills),
  };
}

function tripFuel(km: number, fills: readonly FillUp[]): TripFuel | null {
  const last = [...fills].sort(
    (a, b) => b.odometer - a.odometer || b.createdAt.localeCompare(a.createdAt),
  )[0];
  if (!last || !(last.liters > 0) || !(last.cost > 0)) {
    return null;
  }
  const gas = isGas(last);
  const per100 = fuelDashboardMetrics(fills, gas ? 'cng' : 'all').recentL100;
  if (per100 == null) {
    return null;
  }
  const unitPrice = last.unitPrice ?? last.cost / last.liters;
  const amount = (km * per100) / 100;
  return { amount, cost: amount * unitPrice, per100, unitPrice, gas };
}
