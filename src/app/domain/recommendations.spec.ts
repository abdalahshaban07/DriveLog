import { describe, expect, it } from 'vitest';
import { buildMonthOutlook, buildRecommendations, currentMonthSpend } from './recommendations';
import type { Breakdown, Car, FillUp, Maintenance, Settings } from './models';

const settings: Settings = {
  language: 'en',
  theme: 'dark',
  look: 'receipt',
  currency: 'EGP',
  unitSystem: 'metric',
  installBannerDismissed: true,
  remindersEnabled: true,
};

function car(partial: Partial<Car> & Pick<Car, 'id'>): Car {
  return {
    nickname: 'Test',
    initialOdometer: 1000,
    currentOdometer: 5000,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function fill(
  partial: Partial<FillUp> & Pick<FillUp, 'id' | 'date' | 'cost' | 'liters' | 'odometer' | 'tankFull'>,
): FillUp {
  return {
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('buildMonthOutlook', () => {
  it('sums all expense categories for the current month', () => {
    const now = new Date(2026, 2, 10);
    const fills = [
      fill({ id: 'f1', date: '2026-03-05', cost: 100, liters: 40, odometer: 1100, tankFull: true }),
    ];
    const maintenance = [
      {
        id: 'm1',
        type: 'oil' as const,
        odometer: 1100,
        cost: 50,
        date: '2026-03-06',
        createdAt: '2026-03-06T00:00:00.000Z',
        updatedAt: '2026-03-06T00:00:00.000Z',
      },
    ];
    const outlook = buildMonthOutlook(fills, maintenance, [], [], now);
    expect(outlook.actual).toBe(150);
    expect(outlook.previous).toBe(0);
    expect(outlook.expenseCount).toBe(2);
    expect(currentMonthSpend(fills, maintenance, [], [], now)).toEqual({
      fuel: 100,
      maintenance: 50,
      breakdowns: 0,
      other: 0,
      total: outlook.actual,
    });
  });

  it('keeps last month out of the current month the coach reads', () => {
    const now = new Date(2026, 9, 8);
    const fills = [
      fill({ id: 'early', date: '2026-10-02', cost: 948, liters: 40, odometer: 1, tankFull: true }),
      fill({ id: 'late', date: '2026-10-06', cost: 914, liters: 30, odometer: 2, tankFull: true }),
      fill({ id: 'sept', date: '2026-09-20', cost: 25543, liters: 90, odometer: 3, tankFull: true }),
    ];
    const month = currentMonthSpend(fills, [], [], [], now);
    expect(month.total).toBe(1862);
    expect(month.total).toBe(buildMonthOutlook(fills, [], [], [], now).actual);
  });

  it('sums last month for the comparison', () => {
    const outlook = buildMonthOutlook(
      [
        fill({ id: 'f1', date: '2026-03-05', cost: 100, liters: 40, odometer: 1100, tankFull: true }),
        fill({ id: 'f0', date: '2026-02-20', cost: 80, liters: 30, odometer: 1000, tankFull: true }),
      ],
      [],
      [],
      [],
      new Date(2026, 2, 10),
    );
    expect(outlook.previous).toBe(80);
  });

  it('projects spend when at least 3 days elapsed and one expense', () => {
    const now = new Date(2026, 2, 10);
    const outlook = buildMonthOutlook(
      [fill({ id: 'f1', date: '2026-03-01', cost: 300, liters: 40, odometer: 1100, tankFull: true })],
      [],
      [],
      [],
      now,
    );
    expect(outlook.projected).toBe(Math.round((300 / 10) * 31));
  });

  it('omits projection before day 3 or with no expenses', () => {
    const early = new Date(2026, 2, 2);
    expect(
      buildMonthOutlook(
        [fill({ id: 'f1', date: '2026-03-01', cost: 100, liters: 40, odometer: 1100, tankFull: true })],
        [],
        [],
        [],
        early,
      ).projected,
    ).toBeNull();
    expect(buildMonthOutlook([], [], [], [], new Date(2026, 2, 10)).projected).toBeNull();
  });
});

describe('buildRecommendations', () => {
  it('prioritizes overdue before due soon and caps at three', () => {
    const c = car({
      id: 'c1',
      licenseExpiry: '2026-01-01',
      registrationExpiry: '2026-04-01',
    });
    const recs = buildRecommendations({
      settings,
      car: c,
      fills: [],
      maintenance: [
        {
          id: 'm1',
          carId: 'c1',
          type: 'oil',
          odometer: 4000,
          cost: 100,
          date: '2026-01-01',
          dueDate: '2026-04-01',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      breakdowns: [],
      other: [],
      periods: [],
      today: '2026-03-15',
    });
    expect(recs.length).toBeLessThanOrEqual(3);
    expect(recs[0]?.kind).toBe('overdue');
    expect(recs.some((r) => r.kind === 'dueSoon')).toBe(true);
  });

  it('returns holiday recommendation when due overlaps public holiday', () => {
    const recs = buildRecommendations({
      settings,
      car: car({ id: 'c1' }),
      fills: [],
      maintenance: [
        {
          id: 'm1',
          carId: 'c1',
          type: 'oil',
          odometer: 4000,
          cost: 100,
          date: '2026-05-01',
          dueDate: '2026-06-10',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-01T00:00:00.000Z',
        },
      ],
      breakdowns: [],
      other: [],
      periods: [],
      today: '2026-06-01',
      holidays: [{ date: '2026-06-07', localName: 'Eid' }],
    });
    expect(recs.some((r) => r.kind === 'holiday')).toBe(true);
    expect(recs.find((r) => r.kind === 'holiday')?.route).toBe('/maintenance');
  });

  it('returns fuel recommendation when consumption is high', () => {
    const recs = buildRecommendations({
      settings,
      car: car({ id: 'c1' }),
      fills: [
        fill({
          id: 'a',
          carId: 'c1',
          date: '2026-01-01',
          cost: 100,
          liters: 50,
          odometer: 1000,
          tankFull: true,
          distanceKm: 100,
        }),
        fill({
          id: 'b',
          carId: 'c1',
          date: '2026-02-01',
          cost: 120,
          liters: 60,
          odometer: 1100,
          tankFull: true,
          distanceKm: 100,
        }),
      ],
      maintenance: [],
      breakdowns: [],
      other: [],
      periods: [],
      today: '2026-03-01',
    });
    expect(recs.some((r) => r.kind === 'fuel' && r.id === 'fuel-high')).toBe(true);
  });

  it('returns spending recommendation when fuel dominates period', () => {
    const recs = buildRecommendations({
      settings,
      car: car({ id: 'c1' }),
      fills: [
        fill({
          id: 'f1',
          carId: 'c1',
          date: '2026-03-01',
          cost: 900,
          liters: 40,
          odometer: 1200,
          tankFull: true,
        }),
      ],
      maintenance: [
        {
          id: 'm1',
          carId: 'c1',
          type: 'oil',
          odometer: 1200,
          cost: 100,
          date: '2026-03-02',
          createdAt: '2026-03-02T00:00:00.000Z',
          updatedAt: '2026-03-02T00:00:00.000Z',
        },
      ],
      breakdowns: [],
      other: [],
      periods: [{ id: 'p1', carId: 'c1', startDate: '2026-01-01' }],
      today: '2026-03-15',
    });
    expect(recs.some((r) => r.kind === 'spending')).toBe(true);
  });

  it('falls back to local tip when nothing else matches', () => {
    const recs = buildRecommendations({
      settings,
      car: null,
      fills: [],
      maintenance: [],
      breakdowns: [],
      other: [],
      periods: [],
    });
    expect(recs).toHaveLength(1);
    expect(recs[0]?.kind).toBe('localTip');
  });
});

describe('buildRecommendations: the spending-pace card', () => {
  const oneFill = [
    fill({ id: 'f1', carId: 'c1', date: '2026-03-02', cost: 500, liters: 40, odometer: 1400, tankFull: true }),
  ];
  const threeFills = [
    fill({ id: 'f1', carId: 'c1', date: '2026-03-02', cost: 100, liters: 20, odometer: 1200, tankFull: true }),
    fill({ id: 'f2', carId: 'c1', date: '2026-03-08', cost: 100, liters: 20, odometer: 1400, tankFull: true }),
    fill({ id: 'f3', carId: 'c1', date: '2026-03-14', cost: 100, liters: 20, odometer: 1600, tankFull: true }),
  ];

  it('stays quiet when one early expense is the whole month', () => {
    const recs = buildRecommendations({
      settings,
      car: car({ id: 'c1' }),
      fills: oneFill,
      maintenance: [],
      breakdowns: [],
      other: [],
      periods: [],
      today: '2026-03-05',
    });
    expect(recs.some((r) => r.id === 'spend-pace')).toBe(false);
  });

  it('fires once several rows are in and the pace is still ahead', () => {
    const recs = buildRecommendations({
      settings,
      car: car({ id: 'c1' }),
      fills: threeFills,
      maintenance: [],
      breakdowns: [],
      other: [],
      periods: [],
      today: '2026-03-20',
    });
    expect(recs.some((r) => r.id === 'spend-pace')).toBe(true);
  });
});
