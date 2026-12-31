import type { DateOnly } from './models';
import { SYSTEM_BATTERY_ID, SYSTEM_TIRES_ID } from './part-catalog';

export type Season = 'summer' | 'winter';

export interface SeasonList {
  /** e.g. "2027-summer": putting it away does not touch the next one. */
  id: string;
  season: Season;
  from: DateOnly;
  to: DateOnly;
}

const DAYS: Record<Season, { from: string; to: string }> = {
  summer: { from: '05-01', to: '05-31' },
  winter: { from: '11-15', to: '12-15' },
};

/** What heat and what rain wear out first. */
export const SEASON_PARTS: Record<Season, readonly string[]> = {
  summer: [SYSTEM_BATTERY_ID, 'sys-coolant', SYSTEM_TIRES_ID, 'sys-cabin-filter'],
  winter: [SYSTEM_BATTERY_ID, 'sys-wiper-blades', SYSTEM_TIRES_ID, 'sys-headlight-bulbs'],
};

/** This year's two and the first of the next. */
export function seasonLists(today: DateOnly): SeasonList[] {
  const year = Number(today.slice(0, 4));
  const of = (y: number, season: Season): SeasonList => ({
    id: `${y}-${season}`,
    season,
    from: `${y}-${DAYS[season].from}`,
    to: `${y}-${DAYS[season].to}`,
  });
  return [of(year, 'summer'), of(year, 'winter'), of(year + 1, 'summer')];
}

/** The list to show today, unless it was put away. */
export function seasonNow(today: DateOnly, done?: string): SeasonList | null {
  return (
    seasonLists(today).find((s) => s.from <= today && today <= s.to && s.id !== done) ?? null
  );
}
