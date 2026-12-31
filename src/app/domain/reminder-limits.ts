import { DUE_SOON_DAYS, DUE_SOON_KM } from '../core/config';
import { isNative } from '../core/platform';
import type { DateOnly } from './models';
import { isRamadan } from './occasions';

/** When a due counts as "soon", and when the phone may speak up. */
export interface ReminderLimits {
  /** Local hour of the day, 0 to 23. */
  hour: number;
  /** Another hour while it is Ramadan. Missing = the same hour all year. */
  ramadanHour?: number;
  soonDays: number;
  soonKm: number;
  /** Days without an odometer reading before asking for one. 0 = never ask. */
  askDays: number;
}

export const DEFAULT_LIMITS: ReminderLimits = {
  hour: 9,
  soonDays: DUE_SOON_DAYS,
  soonKm: DUE_SOON_KM,
  askDays: 14,
};

export const SOON_DAYS_OPTIONS = [3, 7, 14, 30] as const;
export const SOON_KM_OPTIONS = [200, 500, 1000, 2000] as const;
export const ASK_DAYS_OPTIONS = [0, 7, 14, 30] as const;

export function normalizeLimits(raw: unknown): ReminderLimits | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const o = raw as Partial<ReminderLimits>;
  const pick = (value: unknown, options: readonly number[], fallback: number) =>
    options.includes(Number(value)) ? Number(value) : fallback;
  const isHour = (value: unknown): value is number =>
    Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 23;
  const hour = Number(o.hour);
  return {
    hour: isHour(hour) ? hour : DEFAULT_LIMITS.hour,
    ...(isHour(o.ramadanHour) ? { ramadanHour: o.ramadanHour } : {}),
    soonDays: pick(o.soonDays, SOON_DAYS_OPTIONS, DEFAULT_LIMITS.soonDays),
    soonKm: pick(o.soonKm, SOON_KM_OPTIONS, DEFAULT_LIMITS.soonKm),
    askDays: pick(o.askDays, ASK_DAYS_OPTIONS, DEFAULT_LIMITS.askDays),
  };
}

/** The hour to speak at on this day. */
export function reminderHour(limits: ReminderLimits, day: DateOnly): number {
  return limits.ramadanHour != null && isRamadan(day) ? limits.ramadanHour : limits.hour;
}

/**
 * The phone app lets the user change these; the web has no screen for them and
 * keeps the defaults, even when the records came from a phone backup.
 */
export function reminderLimits(settings: { reminderLimits?: ReminderLimits }): ReminderLimits {
  return isNative() ? { ...DEFAULT_LIMITS, ...settings.reminderLimits } : DEFAULT_LIMITS;
}
