import type { DateOnly } from './models';
import { todayDateOnly } from './dues';

/**
 * Suggested change intervals per built-in part, shown when logging maintenance
 * as an editable starting point. They are ESTIMATES for guidance only, based
 * on common manufacturer schedules and AAA guidance:
 *  - Oil/filter: 5,000-10,000 km or 6-12 months (manufacturer schedules;
 *    severe heat/dust driving sits at the short end).
 *  - Battery: ~3 years in hot climates, 5+ in cool ones (AAA).
 *  - Air/cabin filters: 12,000-15,000 miles (~20,000-24,000 km) or yearly (AAA).
 *  - Brake pads: 20,000-25,000 miles (~32,000-40,000 km) in very severe
 *    heavy-traffic city use, 40,000-60,000 miles on average (Chevrolet).
 *  - Serpentine belt ~60,000-100,000 km, timing belt ~100,000-160,000 km
 *    (manufacturer schedules vary widely; check the service book).
 *  - Tires: age limit ~4-6 years; tread wear usually first around 40,000 km.
 * The exact car's service manual always wins.
 */
export interface PartInterval {
  km?: number;
  months?: number;
}

export const PART_INTERVALS: Readonly<Record<string, PartInterval>> = {
  'sys-engine-oil': { km: 5_000, months: 6 },
  'sys-oil-filter': { km: 5_000, months: 6 },
  'sys-air-filter': { km: 20_000, months: 12 },
  'sys-cabin-filter': { km: 20_000, months: 12 },
  'sys-battery': { months: 36 },
  'sys-tires': { km: 40_000, months: 48 },
  'sys-serpentine-belt': { km: 60_000, months: 48 },
  'sys-timing-belt': { km: 100_000, months: 60 },
  'sys-brake-pads': { km: 30_000, months: 24 },
};

export interface DueSuggestion {
  dueKm?: number;
  dueDate?: DateOnly;
}

/** Next due from a fresh service today: odometer + km, today + months. */
export function suggestNextDue(
  partId: string,
  currentOdometer: number,
  today: DateOnly = todayDateOnly(),
): DueSuggestion | null {
  const interval = PART_INTERVALS[partId];
  if (!interval) {
    return null;
  }
  const out: DueSuggestion = {};
  if (interval.km != null) {
    out.dueKm = currentOdometer + interval.km;
  }
  if (interval.months != null) {
    const [y, m, d] = today.split('-').map(Number) as [number, number, number];
    const dt = new Date(y, m - 1 + interval.months, d);
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    out.dueDate = `${dt.getFullYear()}-${mm}-${dd}`;
  }
  return out;
}
