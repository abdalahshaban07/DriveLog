import { describe, expect, it } from 'vitest';
import { fastestDailyKm, nextOdometerAsk, odometerReadings, type Reading } from './odometer-ask';
import { normalizeLimits, reminderLimits } from './reminder-limits';
import {
  dueCandidates,
  nearestDue,
  notificationId,
  planReminders,
  pruneTold,
  type LocalDue,
  type ReminderCandidate,
} from './reminder-plan';

const limits = { soonDays: 14, soonKm: 500 };
const make = (due: LocalDue, stage: string, by: string) => ({
  url: '/maintenance',
  text: (day: string) => ({ title: `${stage} ${by}`, body: `${due.label} ${day}` }),
});
const plan = (
  dues: LocalDue[],
  odometer: number,
  now: Date,
  told: Record<string, number> = {},
  use = limits,
) => {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return planReminders(dueCandidates(dues, odometer, today, use, make), now, () => 9, told);
};

describe('reminders by date', () => {
  const due: LocalDue = { id: 'license', label: 'Licence', dueDate: '2026-03-20' };

  it('plans both reminders ahead, at the chosen hour', () => {
    const out = plan([due], 0, new Date(2026, 0, 1, 12));
    expect(out.map((r) => [r.title, r.at])).toEqual([
      ['soon date', new Date(2026, 2, 6, 9)],
      ['overdue date', new Date(2026, 2, 20, 9)],
    ]);
  });

  it('uses the days the user chose', () => {
    const out = plan([due], 0, new Date(2026, 0, 1), {}, { soonDays: 3, soonKm: 500 });
    expect(out[0]!.at).toEqual(new Date(2026, 2, 17, 9));
  });

  it('speaks at the next hour when the window is already open', () => {
    expect(plan([due], 0, new Date(2026, 2, 10, 8))[0]!.at).toEqual(new Date(2026, 2, 10, 9));
    expect(plan([due], 0, new Date(2026, 2, 10, 10))[0]!.at).toEqual(new Date(2026, 2, 11, 9));
    expect(plan([due], 0, new Date(2026, 2, 10, 10))[0]!.body).toBe('Licence 2026-03-11');
  });

  it('says nothing twice, and speaks again when the date changes', () => {
    const now = new Date(2026, 2, 10, 10);
    const told = { 'license.soon.2026-03-20|': new Date(2026, 2, 6, 9).getTime() };
    expect(plan([due], 0, now, told).map((r) => r.title)).toEqual(['overdue date']);
    const moved = { ...due, dueDate: '2026-03-22' };
    expect(plan([moved], 0, now, told).map((r) => r.title)).toEqual(['soon date', 'overdue date']);
  });

  it('drops an overdue date after a week', () => {
    expect(plan([due], 0, new Date(2026, 2, 28, 10))).toEqual([]);
  });
});

describe('reminders by km', () => {
  const oil: LocalDue = { id: 'maint-1', label: 'Oil', dueKm: 46_000 };
  const now = new Date(2026, 2, 10, 22);

  it('stays silent until a real reading is close', () => {
    expect(plan([oil], 45_499, now)).toEqual([]);
  });

  it('speaks at once on the reading that gets close, then on the one that reaches it', () => {
    const close = plan([oil], 45_500, now);
    expect(close.map((r) => r.title)).toEqual(['soon km']);
    expect(close[0]!.at).toEqual(now);
    const told = { [close[0]!.key]: now.getTime() };
    expect(plan([oil], 45_800, now, told)).toEqual([]);
    expect(plan([oil], 46_000, now, told).map((r) => r.title)).toEqual(['overdue km']);
  });

  it('lets whichever comes first speak when an item has both', () => {
    const both = { ...oil, dueDate: '2026-03-20' };
    expect(plan([both], 45_600, now).map((r) => r.title)).toEqual(['soon km', 'overdue date']);
    expect(plan([both], 46_100, now).map((r) => r.title)).toEqual(['overdue km']);
    expect(plan([both], 40_000, now).map((r) => r.title)).toEqual(['soon date', 'overdue date']);
  });

  it('never sends more than three at once', () => {
    const many = [1, 2, 3, 4, 5].map((n) => ({ id: `m${n}`, label: 'x', dueKm: 100 }));
    expect(plan(many, 200, now)).toHaveLength(3);
  });
});

describe('the record of what was told', () => {
  it('forgets items that are gone', () => {
    const cands = [{ key: 'a' }] as ReminderCandidate[];
    expect(pruneTold({ a: 1, b: 2 }, cands)).toEqual({ a: 1 });
  });

  it('gives each reminder its own positive id', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => notificationId(`maint-${i}.soon`));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id > 0 && id <= 0x7fffffff)).toBe(true);
  });
});

describe('when to ask for the odometer', () => {
  const steady = (perWeek: number): Reading[] =>
    [0, 1, 2, 3, 4].map((w) => ({
      date: `2026-03-${String(1 + w * 7).padStart(2, '0')}`,
      km: 40_000 + w * perWeek,
    }));
  const ask = (readings: Reading[], dueKm?: number, askDays = 14) =>
    nextOdometerAsk({
      readings,
      kmDues: dueKm ? [{ label: 'Oil', dueKm }] : [],
      askDays,
      soonKm: 500,
      today: '2026-03-30',
    });

  it('asks every two weeks when nothing is close', () => {
    expect(ask(steady(100))?.on).toBe('2026-04-12');
    expect(ask(steady(100), 60_000)?.on).toBe('2026-04-12');
  });

  it('asks someone who drives a lot sooner than someone who drives little', () => {
    // 1,000 km a week from 44,000: 45,500 is about ten days away.
    expect(ask(steady(1000), 46_000)?.on).toBe('2026-04-08');
    expect(ask(steady(50), 46_000)?.on).toBe('2026-04-12');
  });

  it('follows the fastest stretch, not the average', () => {
    const uneven = steady(50);
    uneven[2] = { date: '2026-03-15', km: 41_400 };
    uneven[3] = { date: '2026-03-22', km: 41_450 };
    uneven[4] = { date: '2026-03-29', km: 41_500 };
    // 1,350 km in one week; the average over the month is far lower.
    expect(fastestDailyKm(uneven, '2026-03-30')).toBeCloseTo(1350 / 7);
    expect(ask(uneven, 43_000)?.on).toBe('2026-04-03');
  });

  it('never asks within three days of a reading', () => {
    expect(ask(steady(3000), 52_501)?.on).toBe('2026-04-01');
  });

  it('does no arithmetic on a single reading or a few days', () => {
    const few = [
      { date: '2026-03-27', km: 40_000 },
      { date: '2026-03-29', km: 40_900 },
    ];
    expect(fastestDailyKm(few, '2026-03-30')).toBeNull();
    expect(ask(few, 41_500)?.on).toBe('2026-04-12');
  });

  it('reports only what was read', () => {
    const out = ask(steady(100), 41_000);
    expect(out?.last).toEqual({ date: '2026-03-29', km: 40_400 });
    expect(out?.nearest).toEqual({ label: 'Oil', leftKm: 600 });
  });

  it('is silent when turned off or when nothing was ever logged', () => {
    expect(ask(steady(100), 41_000, 0)).toBeNull();
    expect(ask([])).toBeNull();
  });

  it('ignores a typo above the current odometer', () => {
    const car = {
      createdAt: '2026-01-01T10:00:00.000Z',
      initialOdometer: 40_000,
      currentOdometer: 41_000,
      odometerSource: 'manual' as const,
      odometerSetAt: '2026-03-20T10:00:00.000Z',
    };
    const out = odometerReadings(car, [{ date: '2026-02-01', odometer: 410_000 }]);
    expect(out).toEqual([
      { date: '2026-01-01', km: 40_000 },
      { date: '2026-03-20', km: 41_000 },
    ]);
  });
});

describe('the one thing that is due next', () => {
  const next = (...dues: LocalDue[]) => nearestDue(dues, 48_000, '2026-03-01', limits)?.id;
  const oil: LocalDue = { id: 'oil', label: 'Oil', dueKm: 50_000 };
  const licence: LocalDue = { id: 'licence', label: 'Licence', dueDate: '2026-03-20' };

  it('puts what is overdue first', () => {
    const late: LocalDue = { id: 'late', label: 'Belt', dueKm: 47_900 };
    expect(next(licence, oil, late)).toBe('late');
  });

  it('compares km and days by how early each one is warned about', () => {
    // 19 days are 1.4 warnings away, 2,000 km are 4.
    expect(next(oil, licence)).toBe('licence');
    expect(next({ ...oil, dueKm: 48_300 }, licence)).toBe('oil');
  });

  it('is nothing when nothing is due', () => {
    expect(next()).toBeUndefined();
  });
});

describe('limits', () => {
  it('keeps only values the settings screen offers', () => {
    expect(normalizeLimits({ hour: 25, soonDays: 5, soonKm: 1000, askDays: 0 })).toEqual({
      hour: 9,
      soonDays: 14,
      soonKm: 1000,
      askDays: 0,
    });
    expect(normalizeLimits(undefined)).toBeUndefined();
  });

  it('are ignored on the web', () => {
    const settings = { reminderLimits: { hour: 7, soonDays: 30, soonKm: 2000, askDays: 7 } };
    expect(reminderLimits(settings).soonDays).toBe(14);
  });
});
