import type { EconomySegment, FillUp } from './models';

function byOdometer(a: FillUp, b: FillUp): number {
  if (a.odometer !== b.odometer) {
    return a.odometer - b.odometer;
  }
  return a.createdAt.localeCompare(b.createdAt);
}

/**
 * One segment per fill, always from odometer readings.
 * Distance is the odometer gap to the previous fill of the same car (caller filters
 * by car). Liters and cost are that fill's own. Only the first fill, which has no
 * earlier reading, falls back to its stored trip distance. No full or partial tank
 * concept: every fill is just a fill.
 */
export function computeEconomySegments(fillUps: readonly FillUp[]): EconomySegment[] {
  const sorted = [...fillUps].sort(byOdometer);
  const segments: EconomySegment[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const end = sorted[i]!;
    const prev = i > 0 ? sorted[i - 1] : undefined;
    const distance = odometerDistance(end, prev);
    if (!(distance > 0) || !(end.liters > 0) || !Number.isFinite(end.cost)) {
      continue;
    }
    segments.push({
      startId: prev?.id ?? end.id,
      endId: end.id,
      distanceKm: distance,
      litersPer100Km: (end.liters / distance) * 100,
      costPerKm: end.cost / distance,
      totalCost: end.cost,
    });
  }
  return segments;
}

/** Odometer gap to the previous fill. The first fill has none: use its stored trip distance. */
export function odometerDistance(end: FillUp, prev: FillUp | undefined): number {
  if (prev) {
    return end.odometer > prev.odometer ? end.odometer - prev.odometer : 0;
  }
  const stored = end.distanceKm;
  return stored != null && Number.isFinite(stored) && stored > 0 ? stored : 0;
}

/** Same as computeEconomySegments (kept so callers read the same). */
export function computePerFillSegments(fillUps: readonly FillUp[]): EconomySegment[] {
  return computeEconomySegments(fillUps);
}

export function latestEconomy(fillUps: readonly FillUp[]): EconomySegment | null {
  const perFill = computePerFillSegments(fillUps);
  if (perFill.length > 0) {
    return perFill[perFill.length - 1]!;
  }
  const segments = computeEconomySegments(fillUps);
  return segments.length === 0 ? null : segments[segments.length - 1]!;
}

/** Distance-weighted overall. Null unless two+ valid segments (else same as latest). */
export function overallLitersPer100Km(fillUps: readonly FillUp[]): number | null {
  const segments = computeEconomySegments(fillUps);
  if (segments.length < 2) {
    return null;
  }
  let liters = 0;
  let distance = 0;
  for (const s of segments) {
    liters += (s.litersPer100Km * s.distanceKm) / 100;
    distance += s.distanceKm;
  }
  return (liters / distance) * 100;
}

export function monthFuelSpend(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
): number {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const prefix = `${y}-${String(m).padStart(2, '0')}`;
  return fillUps
    .filter((f) => f.date.startsWith(prefix))
    .reduce((sum, f) => sum + f.cost, 0);
}

/** Rolling window for Home cost glance (days). */
const ROLLING_COST_WINDOW_DAYS = 30;

function dateOnlyFromDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function windowStartDateOnly(now: Date, windowDays: number): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (windowDays - 1));
  return dateOnlyFromDate(start);
}

/**
 * Rolling cost/km from economy segments whose end fill date falls in the window.
 * Prefers per-fill segments when any exist; else full-to-full.
 */
export function rollingCostPerKm(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
  windowDays: number = ROLLING_COST_WINDOW_DAYS,
): number | null {
  if (fillUps.length === 0 || windowDays <= 0) {
    return null;
  }
  const byId = new Map(fillUps.map((f) => [f.id, f]));
  const from = windowStartDateOnly(now, windowDays);
  const to = dateOnlyFromDate(now);

  const perFill = computePerFillSegments(fillUps);
  const pool = perFill.length > 0 ? perFill : computeEconomySegments(fillUps);
  let totalCost = 0;
  let totalDistance = 0;
  for (const s of pool) {
    const end = byId.get(s.endId);
    if (!end) {
      continue;
    }
    if (end.date < from || end.date > to) {
      continue;
    }
    if (s.distanceKm <= 0) {
      continue;
    }
    totalCost += s.totalCost;
    totalDistance += s.distanceKm;
  }
  if (totalDistance <= 0) {
    return null;
  }
  return totalCost / totalDistance;
}

export type FuelMonthCompare = {
  current: number;
  previous: number;
  deltaAbs: number;
  deltaPct: number | null;
  /** Last day of each compared window: day 1..today, and the matching days last month. */
  currentEnd: string;
  previousEnd: string;
};

/** Fuel spend between two DateOnly bounds, both inclusive. */
export function fuelSpendBetween(
  fillUps: readonly FillUp[],
  start: string,
  end: string,
): number {
  return fillUps
    .filter((f) => f.date >= start && f.date <= end)
    .reduce((sum, f) => sum + f.cost, 0);
}

/**
 * Fuel-only spend this month vs last month, over the same day window.
 * A part-month is never weighed against a whole month: both sides stop on the
 * same day number (clamped to the shorter month), so 31 days are not compared
 * with 28. Null when both windows are empty.
 */
export function fuelMonthCompare(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
): FuelMonthCompare | null {
  const window = sameDayWindows(now);
  const current = fuelSpendBetween(fillUps, window.currentStart, window.currentEnd);
  const previous = fuelSpendBetween(fillUps, window.previousStart, window.previousEnd);
  if (current <= 0 && previous <= 0) {
    return null;
  }
  const deltaAbs = current - previous;
  const deltaPct = previous > 0 ? (deltaAbs / previous) * 100 : null;
  return {
    current,
    previous,
    deltaAbs,
    deltaPct,
    currentEnd: window.currentEnd,
    previousEnd: window.previousEnd,
  };
}

export type FuelBillReason = 'price' | 'distance' | 'consumption' | 'liters';

export type FuelBillWhy = {
  direction: 'up' | 'down';
  reason: FuelBillReason;
};

type MonthFuelParts = {
  cost: number;
  liters: number;
  km: number;
  /** Every liter in the month has a distance, so L/100 is the whole bill. */
  distanceComplete: boolean;
};

function monthFuelParts(fills: readonly FillUp[], start: string, end: string): MonthFuelParts {
  let cost = 0;
  let liters = 0;
  let km = 0;
  let distanceComplete = true;
  let any = false;
  for (const f of fills) {
    if (f.date < start || f.date > end) {
      continue;
    }
    any = true;
    cost += f.cost;
    liters += f.liters;
    const distance = f.distanceKm;
    if (distance != null && Number.isFinite(distance) && distance > 0) {
      km += distance;
    } else if (f.liters > 0) {
      distanceComplete = false;
    }
  }
  if (!any) {
    distanceComplete = false;
  }
  return { cost, liters, km, distanceComplete };
}

/**
 * Why this month's fuel bill moved vs last month.
 * Names the largest same-sign driver. Price × liters always.
 * Distance vs consumption only when every liter in both months has a distance.
 * ponytail: one cause. A close second stays hidden — emit it if the gap should show.
 */
export function fuelBillWhy(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
  flatPct: number = TANK_ECONOMY_FLAT_PCT,
): FuelBillWhy | null {
  // Same day window on both sides, so the reason is not an artefact of month length.
  const window = sameDayWindows(now);
  const current = monthFuelParts(fillUps, window.currentStart, window.currentEnd);
  const previous = monthFuelParts(fillUps, window.previousStart, window.previousEnd);
  if (current.cost <= 0 || previous.cost <= 0 || current.liters <= 0 || previous.liters <= 0) {
    return null;
  }
  const delta = current.cost - previous.cost;
  if (Math.abs((delta / previous.cost) * 100) < flatPct) {
    return null;
  }
  const priceThen = previous.cost / previous.liters;
  const priceNow = current.cost / current.liters;
  const effects: { reason: FuelBillReason; value: number }[] = [];
  const canSplit =
    previous.distanceComplete &&
    current.distanceComplete &&
    previous.km > 0 &&
    current.km > 0;
  if (canSplit) {
    const useThen = (previous.liters / previous.km) * 100;
    const useNow = (current.liters / current.km) * 100;
    effects.push({
      reason: 'price',
      value: ((priceNow - priceThen) * useThen * previous.km) / 100,
    });
    effects.push({
      reason: 'consumption',
      value: (priceNow * (useNow - useThen) * previous.km) / 100,
    });
    effects.push({
      reason: 'distance',
      value: (priceNow * useNow * (current.km - previous.km)) / 100,
    });
  } else {
    effects.push({ reason: 'price', value: (priceNow - priceThen) * previous.liters });
    effects.push({ reason: 'liters', value: priceNow * (current.liters - previous.liters) });
  }
  const sign = Math.sign(delta);
  const same = effects.filter((e) => e.value !== 0 && Math.sign(e.value) === sign);
  if (same.length === 0) {
    return null;
  }
  same.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return { direction: delta > 0 ? 'up' : 'down', reason: same[0]!.reason };
}

export type FuelUseReason =
  | 'distance'
  | 'rate'
  | 'both'
  | 'distanceDespiteRate'
  | 'rateDespiteDistance';

export type FuelUseCompare = {
  liters: number;
  previousLiters: number;
  km: number;
  previousKm: number;
  l100: number | null;
  previousL100: number | null;
  pct: number;
  tone: 'up' | 'down' | 'same';
  direction: 'up' | 'down' | null;
  reason: FuelUseReason | null;
  /** Last day of each same-length window (this month, then last month). */
  currentEnd: string;
  previousEnd: string;
};

function dateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Day 1 through today, and the same day count in the previous month. */
function sameDayWindows(now: Date): {
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
} {
  const day = now.getDate();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevDays = new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate();
  const prevDay = Math.min(day, prevDays);
  return {
    currentStart: dateOnly(new Date(now.getFullYear(), now.getMonth(), 1)),
    currentEnd: dateOnly(now),
    previousStart: dateOnly(prev),
    previousEnd: dateOnly(new Date(prev.getFullYear(), prev.getMonth(), prevDay)),
  };
}

function tripKm(end: FillUp, prev: FillUp | undefined): number {
  const stored = end.distanceKm;
  if (stored != null && Number.isFinite(stored) && stored > 0) {
    return stored;
  }
  if (prev && end.odometer > prev.odometer) {
    return end.odometer - prev.odometer;
  }
  return 0;
}

function windowFuelUse(
  fills: readonly FillUp[],
  start: string,
  end: string,
): { liters: number; km: number; complete: boolean } {
  const sorted = [...fills].sort(byOdometer);
  let liters = 0;
  let km = 0;
  let complete = true;
  let any = false;
  for (let i = 0; i < sorted.length; i++) {
    const fill = sorted[i]!;
    if (fill.date < start || fill.date > end) {
      continue;
    }
    any = true;
    liters += fill.liters;
    const distance = tripKm(fill, i > 0 ? sorted[i - 1] : undefined);
    if (distance > 0) {
      km += distance;
    } else if (fill.liters > 0) {
      complete = false;
    }
  }
  if (!any) {
    complete = false;
  }
  return { liters, km, complete };
}

function l100(liters: number, km: number, complete: boolean): number | null {
  if (!complete || km <= 0) {
    return null;
  }
  return Math.round((liters / km) * 1000) / 10;
}

function relMoved(before: number, after: number): boolean {
  if (!(before > 0)) {
    return false;
  }
  return Math.abs(after - before) / before >= TANK_ECONOMY_FLAT_PCT / 100;
}

/**
 * Liters so far this month vs the same number of days last month.
 * If that slice of last month has no fuel, use the whole previous month
 * and skip the reason — the two stretches are different lengths.
 * Hidden when either month still has no fuel.
 */
export function fuelUseCompare(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
): FuelUseCompare | null {
  const windows = sameDayWindows(now);
  const current = windowFuelUse(fillUps, windows.currentStart, windows.currentEnd);
  let previous = windowFuelUse(fillUps, windows.previousStart, windows.previousEnd);
  let previousEnd = windows.previousEnd;
  let aligned = true;
  const monthEnd = dateOnly(new Date(now.getFullYear(), now.getMonth(), 0));
  if (previous.liters <= 0 && monthEnd !== windows.previousEnd) {
    const full = windowFuelUse(fillUps, windows.previousStart, monthEnd);
    if (full.liters > 0) {
      previous = full;
      previousEnd = monthEnd;
      aligned = false;
    }
  }
  if (current.liters <= 0 || previous.liters <= 0) {
    return null;
  }
  const pct = Math.round(((current.liters - previous.liters) / previous.liters) * 100);
  const tone: FuelUseCompare['tone'] =
    Math.abs(pct) < TANK_ECONOMY_FLAT_PCT ? 'same' : pct > 0 ? 'up' : 'down';
  const canSplit =
    aligned && current.complete && previous.complete && current.km > 0 && previous.km > 0;
  let reason: FuelUseReason | null = null;
  if (tone !== 'same' && canSplit) {
    const kmMoved = relMoved(previous.km, current.km);
    const rateThen = (previous.liters / previous.km) * 100;
    const rateNow = (current.liters / current.km) * 100;
    const rateMoved = relMoved(rateThen, rateNow);
    if (kmMoved && rateMoved) {
      const kmSign = Math.sign(current.km - previous.km);
      const rateSign = Math.sign(rateNow - rateThen);
      const literSign = Math.sign(pct);
      if (kmSign === rateSign) {
        reason = 'both';
      } else if (kmSign === literSign) {
        reason = 'distanceDespiteRate';
      } else {
        reason = 'rateDespiteDistance';
      }
    } else if (kmMoved) {
      reason = 'distance';
    } else if (rateMoved) {
      reason = 'rate';
    }
  }
  return {
    liters: current.liters,
    previousLiters: previous.liters,
    km: current.km,
    previousKm: previous.km,
    l100: l100(current.liters, current.km, current.complete),
    previousL100: l100(previous.liters, previous.km, previous.complete),
    pct,
    tone,
    direction: aligned && tone !== 'same' ? tone : null,
    reason,
    currentEnd: windows.currentEnd,
    previousEnd,
  };
}

export type FuelCostGlance = {
  costPerKm: number | null;
  currentMonth: number;
  previousMonth: number;
  deltaPct: number | null;
};

export function buildFuelCostGlance(
  fillUps: readonly FillUp[],
  now: Date = new Date(),
): FuelCostGlance {
  const compare = fuelMonthCompare(fillUps, now);
  return {
    costPerKm: rollingCostPerKm(fillUps, now),
    currentMonth: compare?.current ?? 0,
    previousMonth: compare?.previous ?? 0,
    deltaPct: compare?.deltaPct ?? null,
  };
}

/** Min full segments before below-baseline chip / vs-avg tips can fire. */
const EFFICIENCY_BASELINE_MIN_SEGMENTS = 3;
/** Latest L/100 must be this fraction worse than prior baseline. */
export const EFFICIENCY_WORSE_THRESHOLD = 0.15;
/** |deltaPct| below this → flat vs personal average. */
export const TANK_ECONOMY_FLAT_PCT = 3;

export type EfficiencyBelowBaseline = {
  endId: string;
  lastL100: number;
  baselineL100: number;
  pctWorse: number;
};

export type TankEconomyVsAvg = {
  endId: string;
  currentL100: number;
  baselineL100: number;
  /** (current - baseline) / baseline * 100; positive = higher use. */
  deltaPct: number;
  direction: 'better' | 'worse' | 'flat';
};

function segmentsForBaseline(fillUps: readonly FillUp[]): EconomySegment[] {
  const perFill = computePerFillSegments(fillUps);
  return perFill.length > 0 ? perFill : computeEconomySegments(fillUps);
}

/**
 * Latest segment L/100 vs distance-weighted average of prior segments.
 * Needs ≥3 segments (latest + ≥2 priors). Lower L/100 = better.
 */
export function tankEconomyVsAvg(
  fillUps: readonly FillUp[],
  minSegments: number = EFFICIENCY_BASELINE_MIN_SEGMENTS,
  flatPct: number = TANK_ECONOMY_FLAT_PCT,
): TankEconomyVsAvg | null {
  const segments = segmentsForBaseline(fillUps);
  if (segments.length < minSegments) {
    return null;
  }
  const last = segments[segments.length - 1]!;
  const prior = segments.slice(0, -1);
  let liters = 0;
  let distance = 0;
  for (const s of prior) {
    liters += (s.litersPer100Km * s.distanceKm) / 100;
    distance += s.distanceKm;
  }
  if (distance <= 0) {
    return null;
  }
  const baselineL100 = (liters / distance) * 100;
  if (baselineL100 <= 0) {
    return null;
  }
  const deltaPct = ((last.litersPer100Km - baselineL100) / baselineL100) * 100;
  let direction: TankEconomyVsAvg['direction'] = 'flat';
  if (deltaPct <= -flatPct) {
    direction = 'better';
  } else if (deltaPct >= flatPct) {
    direction = 'worse';
  }
  return {
    endId: last.endId,
    currentL100: last.litersPer100Km,
    baselineL100,
    deltaPct,
    direction,
  };
}

/**
 * True when latest segment L/100 is ≥15% worse than distance-weighted
 * baseline of prior segments (≥3 total). Prefers per-fill segments.
 */
export function efficiencyBelowBaseline(
  fillUps: readonly FillUp[],
  minSegments: number = EFFICIENCY_BASELINE_MIN_SEGMENTS,
  worseThreshold: number = EFFICIENCY_WORSE_THRESHOLD,
): EfficiencyBelowBaseline | null {
  const cmp = tankEconomyVsAvg(fillUps, minSegments, 0);
  if (!cmp || cmp.deltaPct < worseThreshold * 100) {
    return null;
  }
  return {
    endId: cmp.endId,
    lastL100: cmp.currentL100,
    baselineL100: cmp.baselineL100,
    pctWorse: cmp.deltaPct,
  };
}

export function knownOdometer(
  initialOdometer: number,
  fillUps: readonly FillUp[],
  maintenance: readonly { odometer: number }[],
): number {
  let max = initialOdometer;
  for (const f of fillUps) {
    if (f.odometer > max) {
      max = f.odometer;
    }
  }
  for (const m of maintenance) {
    if (m.odometer > max) {
      max = m.odometer;
    }
  }
  return max;
}
