import type { Breakdown, DateOnly, FillUp, Maintenance, OtherExpense } from './models';
import { buildMonthShare, type MonthShare } from './month-share';

export interface YearShare {
  year: number;
  total: number;
  fillCount: number;
  /** Null when no fill of the year stored a distance. */
  km: number | null;
  /** Null when only one month has anything to pay for. */
  dearest: { prefix: string; total: number } | null;
  /** The year before, when it was recorded from its first month. Half a year is no comparison. */
  before: number | null;
}

interface Records {
  fills: readonly FillUp[];
  maintenance: readonly Maintenance[];
  breakdowns: readonly Breakdown[];
  other: readonly OtherExpense[];
}

/** The summary of a year waits on Home this long into the next one. */
const SHOWN_UNTIL = '01-15';

/** The year whose summary is due today, or null for the rest of the year. */
export function yearToTell(today: DateOnly): number | null {
  return today.slice(5) <= SHOWN_UNTIL ? Number(today.slice(0, 4)) - 1 : null;
}

function months(rows: Records, year: number): MonthShare[] {
  return Array.from({ length: 12 }, (_, month) =>
    buildMonthShare(
      rows.fills,
      rows.maintenance,
      rows.breakdowns,
      rows.other,
      new Date(year, month, 1),
    ),
  );
}

const sum = (list: readonly MonthShare[], of: (m: MonthShare) => number): number =>
  list.reduce((total, m) => total + of(m), 0);

/** Null when nothing was recorded in that year. */
export function buildYearShare(rows: Records, year: number): YearShare | null {
  const list = months(rows, year);
  const total = sum(list, (m) => m.total);
  const fillCount = sum(list, (m) => m.fillCount);
  if (!total && !fillCount) {
    return null;
  }
  const paid = list.filter((m) => m.total > 0);
  const dearest = paid.reduce<MonthShare | null>(
    (best, m) => (best && best.total >= m.total ? best : m),
    null,
  );
  const measured = list.filter((m) => m.km != null);
  const first = [...rows.fills, ...rows.maintenance, ...rows.breakdowns, ...rows.other]
    .map((row) => row.date)
    .sort()[0];
  const before =
    first && first < `${year - 1}-02-01` ? sum(months(rows, year - 1), (m) => m.total) : 0;
  return {
    year,
    total,
    fillCount,
    km: measured.length ? sum(measured, (m) => m.km ?? 0) : null,
    dearest: dearest && paid.length > 1 ? { prefix: dearest.prefix, total: dearest.total } : null,
    before: before > 0 ? before : null,
  };
}
