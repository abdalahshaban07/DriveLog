import { computeEconomySegments } from './economy';
import { isGas, liquidFills } from './fuel-kind';
import type { Car, FillUp } from './models';

export interface FuelRangeEstimate {
  /** Remaining range, rounded to 5 km — an estimate, not a promise. */
  kmLeft: number;
  /** Unrounded days of driving left at the observed pace, counted from the last reading. */
  daysLeft: number;
  litersLeft: number;
  /** 0..1 for the gauge. */
  tankRatio: number;
  kmPerDay: number;
  l100: number;
  capacity: number;
  /** Days of history behind the pace. */
  basedOnDays: number;
  /** No odometer reading since the last fill: the figures stand as of that fill, not today. */
  atLastFill: boolean;
  low: boolean;
  empty: boolean;
}

/** Minimum history before the estimate is honest enough to show. */
export const RANGE_MIN_SPAN_DAYS = 14;
/** Nudge fires at or below this many days left. */
export const RANGE_LOW_DAYS = 2;
/** Fills replayed to estimate the tank. A longer replay only piles up rounding drift. */
const TANK_REPLAY_FILLS = 5;
/** Absurd economy means bad data, not a thirsty car. */
const MAX_SANE_L100 = 100;

function daySpan(fromDay: string, toDay: string): number {
  const a = new Date(`${fromDay}T12:00:00`).getTime();
  const b = new Date(`${toDay}T12:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return -1;
  }
  return Math.round((b - a) / 86_400_000);
}

function todayDay(now: Date): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

/**
 * Average economy + observed km/day project the remaining range.
 * Null until two fills and ~two weeks of history exist.
 *
 * Nobody is asked whether the tank was filled. Recent fills are replayed instead: each adds
 * its liters, the km between them burn some, and the tank never goes below empty or above
 * capacity. What was in the tank before the first one is unknown and counts as nothing, so
 * the estimate leans low rather than promise km that may not be there.
 * Only km read off the odometer burn fuel. With no reading since the last fill the range stays
 * as that fill left it and says so; the km driven since are unknown, so they are not guessed.
 */
export function estimateFuelRange(
  car: Pick<Car, 'currentOdometer' | 'tankCapacityLiters'>,
  fills: readonly FillUp[],
  now: Date = new Date(),
): FuelRangeEstimate | null {
  // Two fills are the baseline this card promises. One fill is not a history, even when
  // it carries a stored trip distance that yields a segment.
  if (fills.length < 2) {
    return null;
  }
  const segments = computeEconomySegments(fills);
  if (segments.length === 0) {
    return null;
  }
  const ordered = [...fills]
    .sort((a, b) => a.odometer - b.odometer || a.createdAt.localeCompare(b.createdAt));
  const first = ordered[0]!;
  const last = ordered[ordered.length - 1]!;
  // Two tanks and one odometer: how much petrol is left cannot be worked out.
  if (ordered.slice(-TANK_REPLAY_FILLS).some(isGas)) {
    return null;
  }

  const odometerAhead = car.currentOdometer - last.odometer;
  const today = todayDay(now);
  // The pace divides by the days the odometer actually covers, not by the days since it stalled.
  const span = daySpan(first.date, odometerAhead > 0 ? today : last.date);
  if (span < RANGE_MIN_SPAN_DAYS) {
    return null;
  }
  const kmDriven = car.currentOdometer - first.odometer;
  if (kmDriven <= 0) {
    return null;
  }
  const kmPerDay = kmDriven / span;

  let liters = 0;
  let distance = 0;
  for (const s of segments) {
    liters += (s.litersPer100Km * s.distanceKm) / 100;
    distance += s.distanceKm;
  }
  const l100 = distance > 0 ? (liters / distance) * 100 : 0;
  if (!(l100 > 0) || l100 > MAX_SANE_L100) {
    return null;
  }

  const configured = car.tankCapacityLiters;
  const capacity =
    configured != null && Number.isFinite(configured) && configured > 0
      ? configured
      : Math.max(...liquidFills(ordered).map((fill) => fill.liters));

  const burn = (km: number): number => (Math.max(0, km) * l100) / 100;
  let tank = 0;
  let odometer = first.odometer;
  for (const fill of ordered.slice(-TANK_REPLAY_FILLS)) {
    tank = Math.max(0, tank - burn(fill.odometer - odometer));
    tank = Math.min(capacity, tank + Math.max(0, fill.liters));
    odometer = fill.odometer;
  }

  const atLastFill = odometerAhead <= 0 && daySpan(last.date, today) > 0;
  const remaining = Math.max(0, tank - burn(odometerAhead));

  const rawKm = (remaining * 100) / l100;
  const kmLeft = Math.round(rawKm / 5) * 5;
  const daysLeft = rawKm / kmPerDay;
  return {
    kmLeft,
    daysLeft,
    litersLeft: Math.round(remaining * 10) / 10,
    tankRatio: remaining / capacity,
    kmPerDay: Math.round(kmPerDay * 10) / 10,
    l100: Math.round(l100 * 10) / 10,
    capacity,
    basedOnDays: span,
    atLastFill,
    // Days counted from an old fill say nothing about today, so they raise no alarm.
    low: (!atLastFill && daysLeft <= RANGE_LOW_DAYS) || kmLeft <= 0,
    empty: kmLeft <= 0,
  };
}