import { addDays, statusForKm, todayDateOnly } from './dues';
import { daysUntil } from './expense-period';
import type { DateOnly } from './models';
import { PUSH_OVERDUE_GRACE_DAYS } from './push-schedule';

/** Android lets the user silence each of these on its own. */
export type ReminderChannel = 'dues' | 'odometer' | 'prices' | 'summary' | 'backup' | 'updates';

export interface ReminderText {
  title: string;
  body: string;
}

/** Something worth saying, and the days on which it is worth saying. */
export interface ReminderCandidate {
  /** Same key = same news. It is told once. */
  key: string;
  channel: ReminderChannel;
  fireOn: DateOnly;
  expireOn: DateOnly;
  /** News from a reading the user just logged: no reason to wait for the hour. */
  now?: boolean;
  url: string;
  action?: 'send-backup';
  /** Built for the day it shows, so "3 days left" is true on that day. */
  text: (day: DateOnly) => ReminderText;
}

export interface PlannedReminder extends ReminderText {
  key: string;
  channel: ReminderChannel;
  at: Date;
  url: string;
  action?: 'send-backup';
}

/** One item that is due by date, by km, or by whichever comes first. */
export interface LocalDue {
  id: string;
  label: string;
  dueDate?: DateOnly;
  dueKm?: number;
}

export type DueStage = 'soon' | 'overdue';

/** Never flood the phone after a restore or a long absence. */
export const MAX_NOW = 3;
/** Android keeps up to 500 alarms per app; a year of reminders is far below this. */
const MAX_PLANNED = 60;

/**
 * Two pieces of news per item: it is close, and it is due. Km news needs a real
 * reading, so it is told now or not at all; dates can be planned ahead.
 */
export function dueCandidates(
  dues: readonly LocalDue[],
  odometer: number,
  today: DateOnly,
  limits: { soonDays: number; soonKm: number },
  make: (
    due: LocalDue,
    stage: DueStage,
    by: 'date' | 'km',
  ) => Pick<ReminderCandidate, 'url' | 'text'>,
): ReminderCandidate[] {
  const out: ReminderCandidate[] = [];
  for (const due of dues) {
    const stamp = `${due.dueDate ?? ''}|${due.dueKm ?? ''}`;
    const key = (stage: DueStage) => `${due.id}.${stage}.${stamp}`;
    const kmStatus =
      due.dueKm == null ? 'future' : statusForKm(due.dueKm, odometer, limits.soonKm);
    const kmStage: DueStage | null =
      kmStatus === 'overdue' ? 'overdue' : kmStatus === 'dueSoon' ? 'soon' : null;
    if (kmStage) {
      out.push({
        key: key(kmStage),
        channel: 'dues',
        fireOn: today,
        expireOn: today,
        now: true,
        ...make(due, kmStage, 'km'),
      });
    }
    if (!due.dueDate) {
      continue;
    }
    // Whichever comes first speaks. The date only adds what the km has not said.
    if (!kmStage) {
      out.push({
        key: key('soon'),
        channel: 'dues',
        fireOn: addDays(due.dueDate, -limits.soonDays),
        expireOn: addDays(due.dueDate, -1),
        ...make(due, 'soon', 'date'),
      });
    }
    if (kmStage !== 'overdue') {
      out.push({
        key: key('overdue'),
        channel: 'dues',
        fireOn: due.dueDate,
        expireOn: addDays(due.dueDate, PUSH_OVERDUE_GRACE_DAYS),
        ...make(due, 'overdue', 'date'),
      });
    }
  }
  return out;
}

/** The one to show when there is room for one: overdue first, then whichever is closest to its own warning. */
export function nearestDue(
  dues: readonly LocalDue[],
  odometer: number,
  today: DateOnly,
  limits: { soonDays: number; soonKm: number },
): LocalDue | null {
  const rank = (due: LocalDue): number =>
    Math.min(
      due.dueKm == null ? Infinity : (due.dueKm - odometer) / Math.max(1, limits.soonKm),
      due.dueDate ? daysUntil(due.dueDate, today) / Math.max(1, limits.soonDays) : Infinity,
    );
  return dues.reduce<LocalDue | null>(
    (best, due) => (best && rank(best) <= rank(due) ? best : due),
    null,
  );
}

/** `told` holds the time each key was (or will be) shown, in ms. */
export function planReminders(
  candidates: readonly ReminderCandidate[],
  now: Date,
  hour: (day: DateOnly) => number,
  told: Readonly<Record<string, number>>,
): PlannedReminder[] {
  const today = todayDateOnly(now);
  const slot = (day: DateOnly): Date => {
    const [y, m, d] = day.split('-').map(Number) as [number, number, number];
    return new Date(y, m - 1, d, hour(day));
  };
  const nextDay = slot(today) > now ? today : addDays(today, 1);
  const immediate: PlannedReminder[] = [];
  const later: PlannedReminder[] = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    const at = told[c.key];
    if (seen.has(c.key) || (at != null && at <= now.getTime())) {
      continue;
    }
    seen.add(c.key);
    const day = c.now || c.fireOn > nextDay ? c.fireOn : nextDay;
    if (day > c.expireOn) {
      continue;
    }
    const planned: PlannedReminder = {
      key: c.key,
      channel: c.channel,
      at: c.now ? now : slot(day),
      url: c.url,
      ...(c.action ? { action: c.action } : {}),
      ...c.text(day),
    };
    (c.now ? immediate : later).push(planned);
  }
  later.sort((a, b) => a.at.getTime() - b.at.getTime() || a.key.localeCompare(b.key));
  return [...immediate.slice(0, MAX_NOW), ...later].slice(0, MAX_PLANNED);
}

/** Keeps what is still being talked about, so the record never grows. */
export function pruneTold(
  told: Readonly<Record<string, number>>,
  candidates: readonly ReminderCandidate[],
): Record<string, number> {
  const live = new Set(candidates.map((c) => c.key));
  return Object.fromEntries(Object.entries(told).filter(([key]) => live.has(key)));
}

/** Android wants a positive 31-bit number for each notification. */
export function notificationId(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 1) || 1;
}
