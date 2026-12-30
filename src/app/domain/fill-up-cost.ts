import type { CountryFuelPrices } from '../data/remote';
import { isGas, liquidFills } from './fuel-kind';
import type { FillUp, FuelGrade } from './models';

/** Round to 2 decimal places for currency storage. */
export function computeFillUpCost(liters: number, unitPrice: number): number {
  if (!Number.isFinite(liters) || !Number.isFinite(unitPrice) || liters <= 0 || unitPrice < 0) {
    return 0;
  }
  return Math.round(liters * unitPrice * 100) / 100;
}

export function priceForGrade(
  prices: CountryFuelPrices | null,
  grade: FuelGrade,
): number | null {
  if (!prices) {
    return null;
  }
  switch (grade) {
    case 'gasoline92':
      return prices.gasoline92 ?? prices.gasoline;
    case 'gasoline95':
      return prices.gasoline95;
    case 'diesel':
      return prices.diesel;
    case 'solar':
      return prices.solar;
    case 'cng':
    case 'custom':
      return null;
    default: {
      const _never: never = grade;
      return _never;
    }
  }
}

export function pickUnitPrice(
  grade: FuelGrade | null,
  countryPrices: CountryFuelPrices | null,
  lastUnitPrice: number | null,
): number | null {
  if (grade) {
    const fromBoard = priceForGrade(countryPrices, grade);
    if (fromBoard != null && fromBoard > 0) {
      return fromBoard;
    }
  }
  if (lastUnitPrice != null && lastUnitPrice > 0) {
    return lastUnitPrice;
  }
  return null;
}

/** True when the selected grade has no national board price (offline / API miss / custom). */
export function needsManualUnitPrice(
  grade: FuelGrade | null,
  countryPrices: CountryFuelPrices | null,
): boolean {
  if (!grade || grade === 'custom') {
    return true;
  }
  const board = priceForGrade(countryPrices, grade);
  return board == null || board <= 0;
}

/** Board → typed manual → last paid. */
export function resolveUnitPrice(
  grade: FuelGrade | null,
  countryPrices: CountryFuelPrices | null,
  lastUnitPrice: number | null,
  manualUnitPrice: number | null,
): number | null {
  if (grade && grade !== 'custom') {
    const board = priceForGrade(countryPrices, grade);
    if (board != null && board > 0) {
      return board;
    }
  }
  if (manualUnitPrice != null && Number.isFinite(manualUnitPrice) && manualUnitPrice > 0) {
    return manualUnitPrice;
  }
  return pickUnitPrice(grade, countryPrices, lastUnitPrice);
}

/** A liter of petrol says nothing about a cubic meter of gas, so each looks at its own. */
export function lastFillUnitPriceFromHistory(
  fills: readonly FillUp[],
  gas = false,
): number | null {
  const sorted = fills.filter((f) => isGas(f) === gas).sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  for (const f of sorted) {
    if (f.unitPrice != null && f.unitPrice > 0) {
      return f.unitPrice;
    }
    if (f.liters > 0 && f.cost >= 0) {
      return Math.round((f.cost / f.liters) * 1000) / 1000;
    }
  }
  return null;
}

export function lastFillWasGas(fills: readonly FillUp[]): boolean {
  const last = [...fills].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  )[0];
  return last != null && isGas(last);
}

/** The petrol or solar used last. Gas is not a grade to pick, see lastFillWasGas(). */
export function lastFuelGrade(fills: readonly FillUp[]): FuelGrade | null {
  const sorted = liquidFills(fills).sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  const grade = sorted.find((f) => f.fuelGrade)?.fuelGrade ?? null;
  // ponytail: diesel removed from picker; treat legacy as solar for new fills
  return grade === 'diesel' ? 'solar' : grade;
}
