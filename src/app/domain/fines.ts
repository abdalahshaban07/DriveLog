import { addDays } from './dues';
import type { DateOnly } from './models';

/** The registration is not renewed while fines are unpaid, so look them up well before. */
export const FINES_AHEAD_DAYS = 30;
/** A look this recent still counts when the reminder's day comes. */
const FRESH_DAYS = 15;

/** The days on which it is worth asking to look the fines up, or null when it was just done. */
export function finesReminder(
  renewal: DateOnly,
  checkedAt: DateOnly | undefined,
): { fireOn: DateOnly; expireOn: DateOnly } | null {
  const fireOn = addDays(renewal, -FINES_AHEAD_DAYS);
  if (checkedAt && checkedAt >= addDays(fireOn, -FRESH_DAYS)) {
    return null;
  }
  return { fireOn, expireOn: addDays(renewal, -1) };
}
