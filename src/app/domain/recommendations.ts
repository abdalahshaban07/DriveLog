import type { PeriodTotals } from './expense-period';
import type { Breakdown, FillUp, Maintenance, OtherExpense } from './models';

export interface MonthOutlook {
  actual: number;
  previous: number;
  projected: number | null;
  elapsedDays: number;
  daysInMonth: number;
  expenseCount: number;
}

function monthPrefix(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function previousMonthPrefix(now: Date): string {
  return monthPrefix(new Date(now.getFullYear(), now.getMonth() - 1, 1));
}

function monthExpenseCount(
  prefix: string,
  fills: readonly FillUp[],
  maintenance: readonly Maintenance[],
  breakdowns: readonly Breakdown[],
  other: readonly OtherExpense[],
): number {
  let count = 0;
  for (const f of fills) {
    if (f.date.startsWith(prefix)) {
      count++;
    }
  }
  for (const m of maintenance) {
    if (m.date.startsWith(prefix)) {
      count++;
    }
  }
  for (const b of breakdowns) {
    if (b.date.startsWith(prefix)) {
      count++;
    }
  }
  for (const o of other) {
    if (o.date.startsWith(prefix)) {
      count++;
    }
  }
  return count;
}

function spendForPrefix(
  prefix: string,
  fills: readonly FillUp[],
  maintenance: readonly Maintenance[],
  breakdowns: readonly Breakdown[],
  other: readonly OtherExpense[],
): PeriodTotals {
  let fuel = 0;
  let maint = 0;
  let br = 0;
  let oth = 0;
  for (const f of fills) {
    if (f.date.startsWith(prefix)) fuel += f.cost;
  }
  for (const m of maintenance) {
    if (m.date.startsWith(prefix) && m.cost != null) maint += m.cost;
  }
  for (const b of breakdowns) {
    if (b.date.startsWith(prefix)) br += b.repairCost;
  }
  for (const o of other) {
    if (o.date.startsWith(prefix)) oth += o.amount;
  }
  return { fuel, maintenance: maint, breakdowns: br, other: oth, total: fuel + maint + br + oth };
}

function monthSpendTotal(
  prefix: string,
  fills: readonly FillUp[],
  maintenance: readonly Maintenance[],
  breakdowns: readonly Breakdown[],
  other: readonly OtherExpense[],
): number {
  return spendForPrefix(prefix, fills, maintenance, breakdowns, other).total;
}

/** Calendar-month buckets. Same total as the month outlook card. */
export function currentMonthSpend(
  fills: readonly FillUp[],
  maintenance: readonly Maintenance[],
  breakdowns: readonly Breakdown[],
  other: readonly OtherExpense[],
  now: Date = new Date(),
): PeriodTotals {
  return spendForPrefix(monthPrefix(now), fills, maintenance, breakdowns, other);
}

export function buildMonthOutlook(
  fills: readonly FillUp[],
  maintenance: readonly Maintenance[],
  breakdowns: readonly Breakdown[],
  other: readonly OtherExpense[],
  now: Date = new Date(),
): MonthOutlook {
  const prefix = monthPrefix(now);
  const elapsedDays = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const actual = monthSpendTotal(prefix, fills, maintenance, breakdowns, other);
  const previous = monthSpendTotal(
    previousMonthPrefix(now),
    fills,
    maintenance,
    breakdowns,
    other,
  );
  const expenseCount = monthExpenseCount(prefix, fills, maintenance, breakdowns, other);
  const projected =
    elapsedDays >= 3 && expenseCount >= 1
      ? Math.round((actual / elapsedDays) * daysInMonth)
      : null;
  return { actual, previous, projected, elapsedDays, daysInMonth, expenseCount };
}
