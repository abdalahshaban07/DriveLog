import { addDays, todayDateOnly } from './dues';
import type { Car, DateOnly } from './models';

/** A number the user really saw on the odometer, and the day they logged it. */
export interface Reading {
  date: DateOnly;
  km: number;
}

export interface OdometerAsk {
  /** First day worth asking. */
  on: DateOnly;
  last: Reading;
  /** The closest service that waits for a km, with what was left at the last reading. */
  nearest?: { label: string; leftKm: number };
}

/** Never ask sooner than this after a reading, whatever the driving looks like. */
export const MIN_ASK_DAYS = 3;
/** Shorter spans say more about one trip than about how someone drives. */
const MIN_SPAN_DAYS = 7;
const LOOK_BACK_DAYS = 180;

const DAY_MS = 86_400_000;
const dayNumber = (date: DateOnly): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

export function odometerReadings(
  car: Pick<
    Car,
    'createdAt' | 'initialOdometer' | 'currentOdometer' | 'odometerSource' | 'odometerSetAt'
  >,
  records: readonly { date: DateOnly; odometer: number }[],
): Reading[] {
  const out: Reading[] = records.map((r) => ({ date: r.date.slice(0, 10), km: r.odometer }));
  if (car.createdAt) {
    out.push({ date: todayDateOnly(new Date(car.createdAt)), km: car.initialOdometer });
  }
  if (car.odometerSource === 'manual' && car.odometerSetAt) {
    out.push({ date: todayDateOnly(new Date(car.odometerSetAt)), km: car.currentOdometer });
  }
  return out
    // Above today's odometer means a typo that was corrected since.
    .filter((r) => r.km > 0 && r.km <= car.currentOdometer && Number.isFinite(dayNumber(r.date)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
}

/**
 * The fastest this driver has gone, in km per day, over a week or more. It only
 * decides when to ask, so asking early beats asking late. Never shown to anyone.
 */
export function fastestDailyKm(readings: readonly Reading[], today: DateOnly): number | null {
  const from = dayNumber(today) - LOOK_BACK_DAYS;
  const recent = readings.filter((r) => dayNumber(r.date) >= from);
  let best = 0;
  let j = 0;
  for (let i = 0; i < recent.length; i++) {
    const start = dayNumber(recent[i]!.date);
    while (j < recent.length && dayNumber(recent[j]!.date) - start < MIN_SPAN_DAYS) {
      j++;
    }
    const end = recent[j];
    if (!end) {
      break;
    }
    best = Math.max(best, (end.km - recent[i]!.km) / (dayNumber(end.date) - start));
  }
  return best > 0 ? best : null;
}

/** When to ask for the odometer next. Null when asking is off or nothing is logged. */
export function nextOdometerAsk(input: {
  readings: readonly Reading[];
  kmDues: readonly { label: string; dueKm: number }[];
  askDays: number;
  soonKm: number;
  today: DateOnly;
}): OdometerAsk | null {
  const last = input.readings[input.readings.length - 1];
  if (!input.askDays || !last) {
    return null;
  }
  const ahead = input.kmDues
    .filter((d) => d.dueKm > last.km)
    .sort((a, b) => a.dueKm - b.dueKm);
  let wait = input.askDays;
  const perDay = fastestDailyKm(input.readings, input.today);
  if (perDay) {
    for (const due of ahead) {
      // The next thing worth knowing: that it became close, or that it was reached.
      const soonAt = due.dueKm - input.soonKm;
      const mark = soonAt > last.km ? soonAt : due.dueKm;
      wait = Math.min(wait, Math.floor((mark - last.km) / perDay));
    }
  }
  const nearest = ahead[0];
  return {
    on: addDays(last.date, Math.max(MIN_ASK_DAYS, wait)),
    last,
    ...(nearest ? { nearest: { label: nearest.label, leftKm: nearest.dueKm - last.km } } : {}),
  };
}
