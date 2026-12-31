import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSettings } from '../data/db-normalize';
import type { MsgKey } from '../i18n/en';
import { en } from '../i18n/en';
import { readAdvisor } from './advisor-intent';
import { rangeBoundsForPreset } from './export-history';
import type { FillUp, Maintenance } from './models';
import { pageLineFact, pageLineSentence, type PageLineBag } from './page-line';
import { formatPush } from './push-schedule';
import { normalizeLimits, reminderHour } from './reminder-limits';
import { planReminders } from './reminder-plan';
import { seasonLists, seasonNow } from './season-list';
import { askLocal, type AdvisorFacts, type CoachLogs } from './smart-advisor';
import { planTrip } from './trip';
import { nextYearly } from './vehicle-docs';
import { buildYearShare, yearToTell } from './year-share';

const stamp = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

function fill(id: string, date: string, odometer: number, extra: Partial<FillUp> = {}): FillUp {
  return { id, date, odometer, liters: 40, cost: 800, ...stamp, ...extra };
}

describe('a trip', () => {
  const fills = [
    fill('a', '2026-10-01', 1000),
    fill('b', '2026-10-11', 1500),
    fill('c', '2026-10-21', 2000, { cost: 840 }),
  ];
  const dues = [
    { label: 'Oil', dueKm: 2300 },
    { label: 'Belt', dueKm: 9000 },
    { label: 'Pads', dueKm: 1900 },
    { label: 'License' },
  ];

  it('names what comes due on the way, late ones first', () => {
    const plan = planTrip(450, 2000, dues, fills);
    expect(plan.dues).toEqual([
      { label: 'Pads', leftKm: -100 },
      { label: 'Oil', leftKm: 300 },
    ]);
    expect(plan.watched).toBe(3);
    expect(planTrip(299, 2000, dues.slice(0, 2), fills).dues).toEqual([]);
  });

  it('works the fuel out from the own average and the last price paid', () => {
    const fuel = planTrip(450, 2000, [], fills).fuel!;
    expect(fuel.per100).toBeCloseTo(8);
    expect(fuel.unitPrice).toBeCloseTo(21);
    expect(fuel.amount).toBeCloseTo(36);
    expect(fuel.cost).toBeCloseTo(756);
    expect(fuel.gas).toBe(false);
  });

  it('says nothing about the fuel without an average', () => {
    expect(planTrip(450, 1000, [], fills.slice(0, 1)).fuel).toBeNull();
    expect(planTrip(450, 1000, [], []).fuel).toBeNull();
  });
});

describe('the year', () => {
  const rows = (fills: FillUp[], maintenance: Maintenance[] = []) => ({
    fills,
    maintenance,
    breakdowns: [],
    other: [],
  });

  it('is told in the first half of January only', () => {
    expect(['2026-12-31', '2027-01-01', '2027-01-15', '2027-01-16'].map(yearToTell)).toEqual([
      null,
      2026,
      2026,
      null,
    ]);
  });

  it('adds up, and names the dearest month', () => {
    const share = buildYearShare(
      rows(
        [
          fill('a', '2026-03-02', 1000, { cost: 500, distanceKm: 300 }),
          fill('b', '2026-04-02', 1300, { cost: 700 }),
          fill('next', '2027-01-01', 1600, { cost: 900 }),
        ],
        [{ id: 'm', type: 'oil', odometer: 1, date: '2026-03-09', cost: 600, ...stamp }],
      ),
      2026,
    );
    expect(share).toEqual({
      year: 2026,
      total: 1800,
      fillCount: 2,
      km: 300,
      dearest: { prefix: '2026-03', total: 1100 },
      before: null,
    });
  });

  it('is compared only with a year recorded from its first month', () => {
    const two = (first: string) =>
      buildYearShare(
        rows([fill('a', first, 1, { cost: 100 }), fill('b', '2026-05-01', 2, { cost: 300 })]),
        2026,
      )?.before;
    expect(two('2025-01-20')).toBe(100);
    expect(two('2025-06-20')).toBeNull();
  });

  it('is nothing when nothing was recorded', () => {
    expect(buildYearShare(rows([]), 2026)).toBeNull();
  });
});

describe('the season lists', () => {
  it('show in their weeks, until they are put away', () => {
    expect(seasonNow('2027-04-30')).toBeNull();
    expect(seasonNow('2027-05-01')?.id).toBe('2027-summer');
    expect(seasonNow('2027-05-20', '2027-summer')).toBeNull();
    expect(seasonNow('2027-11-15', '2027-summer')?.season).toBe('winter');
    expect(seasonNow('2027-12-16')).toBeNull();
  });

  it('are known ahead, over the new year too', () => {
    expect(seasonLists('2026-12-31').at(-1)?.from).toBe('2027-05-01');
  });
});

describe('a yearly date', () => {
  it('is always the next one', () => {
    expect(nextYearly('2027-09-20', '2026-12-31')).toBe('2027-09-20');
    expect(nextYearly('2025-09-20', '2026-09-20')).toBe('2026-09-20');
    expect(nextYearly('2025-09-20', '2026-09-21')).toBe('2027-09-20');
    expect(nextYearly('2024-02-29', '2026-12-31')).toBe('2027-02-28');
    expect(nextYearly('2024-02-29', '2027-12-31')).toBe('2028-02-29');
  });

  it('is not called late on its day', () => {
    const day = (today: string, stage: string) =>
      formatPush(
        {
          id: `doc-1.${stage}.2027-09-20`,
          fireOn: today,
          expireOn: today,
          title: '',
          body: 'رجوع المدارس',
          kind: 'yearly',
          due: '2027-09-20',
        },
        today,
        'ar',
      ).title;
    expect(day('2027-09-06', 'soon')).toBe('DriveLog · مناسبة قرّبت');
    expect(day('2027-09-20', 'overdue')).toBe('DriveLog · مناسبة النهاردة');
  });
});

describe('the reminder hour in Ramadan', () => {
  const limits = normalizeLimits({ hour: 9, ramadanHour: 21 })!;

  it('is used in Ramadan only', () => {
    expect(['2027-02-07', '2027-02-08', '2027-03-08', '2027-03-09'].map((d) => reminderHour(limits, d)))
      .toEqual([9, 21, 21, 9]);
  });

  it('plans each day at its own hour', () => {
    const on = (day: string) => ({
      key: day,
      channel: 'dues' as const,
      fireOn: day,
      expireOn: day,
      url: '/',
      text: () => ({ title: '', body: '' }),
    });
    const plan = planReminders(
      [on('2027-02-15'), on('2027-05-01')],
      new Date(2027, 1, 1, 12),
      (day) => reminderHour(limits, day),
      {},
    );
    expect(plan.map((r) => r.at)).toEqual([new Date(2027, 1, 15, 21), new Date(2027, 4, 1, 9)]);
  });

  it('is the usual hour until one is chosen', () => {
    const plain = normalizeLimits({ hour: 9, ramadanHour: 40 })!;
    expect('ramadanHour' in plain).toBe(false);
    expect(reminderHour(plain, '2027-02-10')).toBe(9);
  });
});

describe('Ramadan and Eid as periods', () => {
  it('are the last ones that began', () => {
    expect(rangeBoundsForPreset('ramadan', '2027-01-05')).toEqual({
      from: '2026-02-18',
      to: '2026-03-19',
    });
    expect(rangeBoundsForPreset('feast', '2027-06-01').from).toBe('2027-05-16');
  });

  it.each([
    ['صرفت كام في رمضان؟', { kind: 'occasion', period: 'ramadan' }],
    ['صرفت كام في رمضان السنة اللي فاتت', { kind: 'occasion', period: 'ramadan', lastYear: true }],
    ['صرفت كام رمضان اللي فات', { kind: 'occasion', period: 'ramadan', past: true }],
    ['صرفت كام في العيد؟', { kind: 'occasion', period: 'feast' }],
    ['صرفت كام في العيد الكبير', { kind: 'occasion', period: 'adha' }],
    ['how much did I spend in Ramadan', { kind: 'occasion', period: 'ramadan' }],
  ])('%s', (question, range) => {
    const read = readAdvisor(question);
    expect(read.intent).toBe('SPENDING_TREND');
    expect(read.window).toBe('range');
    expect(read.range).toEqual(range);
  });

  it.each(['صرفت كام على مواعيد الصيانة', 'صرفت كام في مشوار بعيد'])('%s is no Eid', (question) => {
    expect(readAdvisor(question).range).toBeUndefined();
  });
});

describe('asking about Ramadan', () => {
  const spend = (date: string, amount: number) => ({ date, amount, bucket: 'fuel' as const });
  const spends = [
    spend('2025-03-05', 300),
    spend('2026-02-19', 400),
    spend('2026-03-15', 500),
    spend('2026-06-01', 9999),
    spend('2027-02-09', 700),
  ];
  const ask = (day: string, question: string) => {
    vi.useFakeTimers({ now: new Date(`${day}T12:00:00`), toFake: ['Date'] });
    const { bodyKey, params } = askLocal(
      question,
      {} as AdvisorFacts,
      { currency: 'EGP', spends } as unknown as CoachLogs,
      (key) => key,
    );
    return { key: bodyKey, ...params } as Record<string, unknown>;
  };
  afterEach(() => vi.useRealTimers());

  it('puts the one before beside it', () => {
    expect(ask('2027-04-01', 'صرفت كام في رمضان؟')).toMatchObject({
      key: 'advisor.answer.spendRangeBefore',
      window: 'occasion.ramadan',
      total: 700,
      before: 900,
    });
  });

  it('counts only the same days while it is still running', () => {
    expect(ask('2027-02-10', 'صرفت كام في رمضان؟')).toMatchObject({
      key: 'advisor.answer.spendRangeSameDays',
      total: 700,
      before: 400,
    });
  });

  it('knows last year’s, and the one before this', () => {
    const last = { window: 'occasion.ramadan 2026', total: 900, before: 300 };
    expect(ask('2027-04-01', 'صرفت كام في رمضان السنة اللي فاتت؟')).toMatchObject(last);
    expect(ask('2027-02-10', 'صرفت كام رمضان اللي فات؟')).toMatchObject(last);
    expect(ask('2027-04-01', 'صرفت كام رمضان اللي فات؟')).toMatchObject({ total: 700 });
  });

  it('says so when nothing was recorded in it', () => {
    expect(ask('2027-04-01', 'صرفت كام في العيد؟')['key']).toBe('advisor.answer.spendRangeEmpty');
  });
});

describe('the saved choices', () => {
  it('keep what is known and drop the rest', () => {
    const saved = normalizeSettings({
      occasionsOff: ['trip', 'nonsense', 'trip'],
      seasonDone: '2027-summer',
      yearDone: 2026,
    });
    expect(saved.occasionsOff).toEqual(['trip']);
    expect(saved.seasonDone).toBe('2027-summer');
    expect(saved.yearDone).toBe(2026);
    expect(normalizeSettings({}).occasionsOff ?? []).toEqual([]);
  });
});

describe('the occasion line on Home', () => {
  const bag = {
    today: '2027-02-05',
    fills: [],
    maintenance: [],
    breakdowns: [],
    dues: [],
    upcoming: [],
    health: [],
    budgetRemaining: null,
  } as unknown as PageLineBag;
  const say = (occasion: PageLineBag['occasion']) => {
    const fact = pageLineFact('home', { ...bag, occasion }, 0);
    if (!fact) return null;
    const { key, params } = pageLineSentence(fact, 'en');
    return Object.entries(params ?? {}).reduce<string>(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      en[key as MsgKey],
    );
  };

  it('counts the days to it, and greets on it', () => {
    expect(say({ id: 'ramadan', name: 'Ramadan', days: 3, about: true })).toBe(
      'Ramadan is in about 3 days.',
    );
    expect(say({ id: 'newYear', name: 'New Year', days: 1, about: false })).toBe(
      'New Year is in 1 day.',
    );
    expect(say({ id: 'fitr', name: 'Eid al-Fitr', days: 0, about: true })).toBe(
      'Happy Eid al-Fitr.',
    );
  });

  it('is silent when it is turned off', () => {
    expect(say(null)).toBeNull();
  });
});
