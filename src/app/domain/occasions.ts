import { addDays } from './dues';
import { daysUntil } from './expense-period';
import type { DateOnly } from './models';

export type OccasionId =
  | 'ramadan'
  | 'fitr'
  | 'adha'
  | 'mawlid'
  | 'spring'
  | 'october'
  | 'christmas'
  | 'newYear'
  | 'copticChristmas';

/** What the app does with occasions. Each can be turned off in the settings. */
export const OCCASION_PARTS = ['feast', 'line', 'splash', 'year', 'season', 'ranges', 'trip'] as const;
export type OccasionPart = (typeof OCCASION_PARTS)[number];

export function occasionOn(
  settings: { occasionsOff?: readonly OccasionPart[] },
  part: OccasionPart,
): boolean {
  return !settings.occasionsOff?.includes(part);
}

export interface Occasion {
  id: OccasionId;
  from: DateOnly;
  to: DateOnly;
  /** Hijri dates are calculated. The moon seen in Egypt may put them a day away. */
  about: boolean;
}

interface Hijri {
  y: number;
  m: number;
  d: number;
}

/** 1 Muharram 1447 in the Umm al-Qura calendar, to count months from. */
const START = { year: 1447, day: '2025-06-26' };
const MONTH_DAYS = 29.530588;
/** How long Ramadan is greeted. The feasts are greeted all their days. */
const GREET_DAYS = 3;

let formatter: Intl.DateTimeFormat | null | undefined;

/** The same calendar as Seasons.java. Null where the browser does not have it. */
function calendar(): Intl.DateTimeFormat | null {
  if (formatter === undefined) {
    const made = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });
    formatter = made.resolvedOptions().calendar === 'islamic-umalqura' ? made : null;
  }
  return formatter;
}

function hijri(day: DateOnly): Hijri | null {
  const parts = calendar()?.formatToParts(new Date(`${day}T12:00:00Z`));
  if (!parts) return null;
  const of = (type: string) => parseInt(parts.find((p) => p.type === type)?.value ?? '', 10);
  const found = { y: of('year'), m: of('month'), d: of('day') };
  return Object.values(found).every(Number.isFinite) ? found : null;
}

function gregorian(y: number, m: number, d: number): DateOnly | null {
  const months = (y - START.year) * 12 + (m - 1);
  const guess = addDays(START.day, Math.round(months * MONTH_DAYS) + d - 1);
  for (const off of [0, 1, -1, 2, -2, 3, -3]) {
    const day = addDays(guess, off);
    const at = hijri(day);
    if (at && at.y === y && at.m === m && at.d === d) return day;
  }
  return null;
}

/** The Monday after Coptic Easter, as in Seasons.java. Right until 2099. */
function shamElNessim(year: number): DateOnly {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const f = d + e + 114;
  const month = String(Math.floor(f / 31)).padStart(2, '0');
  return addDays(`${year}-${month}-${String((f % 31) + 1).padStart(2, '0')}`, 14);
}

const remembered = new Map<string, readonly Occasion[]>();

/** From the year before `today` to the year after it, in order. Two are Egypt's own. */
export function occasions(today: DateOnly, country: string): readonly Occasion[] {
  const key = `${today}|${country === 'EG'}`;
  const known = remembered.get(key);
  if (known) return known;
  const out: Occasion[] = [];
  const add = (id: OccasionId, from: DateOnly | null, days: number, about = false): void => {
    if (from) out.push({ id, from, to: addDays(from, days - 1), about });
  };
  const now = hijri(today);
  for (let y = (now?.y ?? 0) - 1; now && y <= now.y + 1; y++) {
    const ramadan = gregorian(y, 9, 1);
    const fitr = gregorian(y, 10, 1);
    add('mawlid', gregorian(y, 3, 12), 1, true);
    if (ramadan && fitr) add('ramadan', ramadan, daysUntil(fitr, ramadan), true);
    add('fitr', fitr, 3, true);
    add('adha', gregorian(y, 12, 10), 4, true);
  }
  const year = Number(today.slice(0, 4));
  for (let y = year - 1; y <= year + 1; y++) {
    add('newYear', `${y}-01-01`, 1);
    add('christmas', `${y}-12-25`, 1);
    if (country === 'EG') {
      add('copticChristmas', `${y}-01-07`, 1);
      add('spring', shamElNessim(y), 1);
      add('october', `${y}-10-06`, 1);
    }
  }
  out.sort((a, b) => a.from.localeCompare(b.from));
  if (remembered.size > 8) remembered.clear();
  remembered.set(key, out);
  return out;
}

const isOn = (o: Occasion, day: DateOnly): boolean => o.from <= day && day <= o.to;

export function isRamadan(day: DateOnly): boolean {
  return hijri(day)?.m === 9;
}

/** What today is, or what comes within `within` days. `days` is 0 on the occasion itself. */
export function nearOccasion(
  today: DateOnly,
  country: string,
  within = 7,
): { occasion: Occasion; days: number } | null {
  const list = occasions(today, country);
  const now = list.find(
    (o) => isOn(o, today) && (o.id !== 'ramadan' || daysUntil(today, o.from) < GREET_DAYS),
  );
  if (now) return { occasion: now, days: 0 };
  const next = list.find((o) => o.from > today);
  if (!next) return null;
  const days = daysUntil(next.from, today);
  return days <= within ? { occasion: next, days } : null;
}

/** Periods that can be asked about by name. "feast" is whichever Eid was last. */
export type NamedPeriod = 'ramadan' | 'fitr' | 'adha' | 'feast';

/** Those that have begun by `today`, the latest first: this one and the year before's at least. */
export function begunPeriods(period: NamedPeriod, today: DateOnly): Occasion[] {
  const found = new Map<string, Occasion>();
  for (const day of [today, addDays(today, -500)]) {
    for (const o of occasions(day, '')) {
      const asked = period === 'feast' ? o.id === 'fitr' || o.id === 'adha' : o.id === period;
      if (asked && o.from <= today) found.set(o.from, o);
    }
  }
  return [...found.values()].sort((a, b) => b.from.localeCompare(a.from));
}

export interface PeriodPair {
  last: Occasion;
  from: DateOnly;
  to: DateOnly;
  /** The same occasion a year before, and only as many days of it as have passed of this one. */
  before: { from: DateOnly; to: DateOnly } | null;
}

export function lastPeriod(period: NamedPeriod, today: DateOnly): PeriodPair | null {
  const list = begunPeriods(period, today);
  const last = list[0];
  if (!last) return null;
  const to = last.to < today ? last.to : today;
  const older = list.find((o) => o.id === last.id && o.from < last.from);
  const sameDays = older && addDays(older.from, daysUntil(to, last.from));
  return {
    last,
    from: last.from,
    to,
    before:
      older && sameDays
        ? { from: older.from, to: last.to <= today || sameDays > older.to ? older.to : sameDays }
        : null,
  };
}

/** The two that close workshops for days. */
export function feasts(today: DateOnly, country: string): Occasion[] {
  return occasions(today, country).filter((o) => o.id === 'fitr' || o.id === 'adha');
}

export interface FeastDue<T> {
  feast: Occasion;
  due: T;
}

/** Around a feast: due shortly before it, during it, or in the two weeks after it. */
const BEFORE_DAYS = 7;
const AFTER_DAYS = 14;
/** How long before a feast it is worth saying. */
export const FEAST_NOTICE_DAYS = 10;

/** The next feast and the first thing that falls due around it. */
export function dueAroundFeast<T extends { dueDate?: DateOnly }>(
  dues: readonly T[],
  today: DateOnly,
  country: string,
): FeastDue<T> | null {
  const feast = feasts(today, country).find((o) => o.from > today);
  if (!feast) return null;
  const from = addDays(feast.from, -BEFORE_DAYS);
  const to = addDays(feast.to, AFTER_DAYS);
  const due = dues
    .filter((d) => d.dueDate && d.dueDate >= today && d.dueDate >= from && d.dueDate <= to)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))[0];
  return due ? { feast, due } : null;
}
