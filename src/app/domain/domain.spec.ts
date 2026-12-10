import { describe, expect, it } from 'vitest';
import { currencyLabel, currencyWord, listCurrencyOptions, validCurrency } from './currencies';
import { knownOdometer, latestEconomy } from './economy';
import { runEconomySelfCheck } from './economy.check';
import { runMaintenanceFieldsSelfCheck } from './maintenance-fields.check';
import type { FillUp } from './models';
import { buildDueItems, nextDueItem, todayDateOnly } from './dues';

function fill(
  partial: Partial<FillUp> & Pick<FillUp, 'id' | 'odometer' | 'liters' | 'cost' | 'tankFull'>,
): FillUp {
  return {
    date: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('fill-up cost', () => {
  it('computes cost from liters and unit price', async () => {
    const { computeFillUpCost, pickUnitPrice } = await import('./fill-up-cost');
    expect(computeFillUpCost(42.5, 1.6)).toBe(68);
    expect(
      pickUnitPrice(
        'gasoline92',
        {
          countryCode: 'EG',
          countryName: 'Egypt',
          currency: 'EGP',
          solar: null,
          diesel: 1.4,
          gasoline92: 1.58,
          gasoline95: 1.62,
          gasoline: null,
        },
        null,
      ),
    ).toBe(1.58);
  });
});

describe('economy', () => {
  it('every fill is a point from odometer gaps: 20 L over 250 km, then 45 L over 250 km', () => {
    runEconomySelfCheck();
    const latest = latestEconomy([
      fill({ id: 'a', odometer: 10000, liters: 50, cost: 70, tankFull: true }),
      fill({ id: 'b', odometer: 10250, liters: 20, cost: 30, tankFull: false }),
      fill({ id: 'c', odometer: 10500, liters: 45, cost: 65, tankFull: true }),
    ]);
    expect(latest?.distanceKm).toBe(250);
    expect(latest?.litersPer100Km).toBe(18);
    expect(latest?.costPerKm).toBe(0.26);
  });

  it('rollingCostPerKm aggregates per-fill segments in the window', async () => {
    const { rollingCostPerKm, fuelMonthCompare, buildFuelCostGlance } = await import('./economy');
    const now = new Date(2026, 2, 20); // Mar 20 2026
    const fills = [
      fill({
        id: 'a',
        odometer: 10000,
        liters: 40,
        cost: 100,
        tankFull: true,
        distanceKm: 200,
        date: '2026-03-10',
      }),
      fill({
        id: 'b',
        odometer: 10200,
        liters: 40,
        cost: 200,
        tankFull: true,
        distanceKm: 200,
        date: '2026-03-18',
      }),
      fill({
        id: 'old',
        odometer: 9800,
        liters: 40,
        cost: 999,
        tankFull: true,
        distanceKm: 100,
        date: '2026-01-01',
      }),
    ];
    // (100+200)/(200+200) = 0.75
    expect(rollingCostPerKm(fills, now, 30)).toBeCloseTo(0.75, 5);
    expect(rollingCostPerKm([], now)).toBeNull();

    const cmp = fuelMonthCompare(fills, now);
    expect(cmp?.current).toBe(300);
    expect(cmp?.previous).toBe(0);
    expect(cmp?.deltaPct).toBeNull();

    const glance = buildFuelCostGlance(fills, now);
    expect(glance.costPerKm).toBeCloseTo(0.75, 5);
    expect(glance.currentMonth).toBe(300);
  });

  it('fuelMonthCompare returns null when both months empty', async () => {
    const { fuelMonthCompare } = await import('./economy');
    expect(fuelMonthCompare([], new Date(2026, 2, 1))).toBeNull();
  });

  it('fuelBillWhy names the largest reason the bill moved', async () => {
    const { fuelBillWhy } = await import('./economy');
    const now = new Date(2026, 2, 20);
    const priced = (
      id: string,
      date: string,
      liters: number,
      cost: number,
      distanceKm: number,
    ) => fill({ id, odometer: 1000, liters, cost, tankFull: true, date, distanceKm });

    expect(
      fuelBillWhy(
        [priced('a', '2026-02-10', 10, 100, 100), priced('b', '2026-03-10', 10, 150, 100)],
        now,
      ),
    ).toEqual({ direction: 'up', reason: 'price' });

    expect(
      fuelBillWhy(
        [priced('a', '2026-02-10', 10, 100, 100), priced('b', '2026-03-10', 20, 200, 200)],
        now,
      ),
    ).toEqual({ direction: 'up', reason: 'distance' });

    expect(
      fuelBillWhy(
        [priced('a', '2026-02-10', 10, 100, 100), priced('b', '2026-03-10', 15, 150, 100)],
        now,
      ),
    ).toEqual({ direction: 'up', reason: 'consumption' });

    expect(
      fuelBillWhy(
        [
          fill({ id: 'a', odometer: 1, liters: 10, cost: 100, tankFull: true, date: '2026-02-10' }),
          fill({ id: 'b', odometer: 2, liters: 20, cost: 200, tankFull: true, date: '2026-03-10' }),
        ],
        now,
      ),
    ).toEqual({ direction: 'up', reason: 'liters' });

    expect(
      fuelBillWhy(
        [priced('a', '2026-02-10', 10, 100, 100), priced('b', '2026-03-10', 10, 102, 100)],
        now,
      ),
    ).toBeNull();
    expect(fuelBillWhy([priced('a', '2026-03-10', 10, 100, 100)], now)).toBeNull();
  });

  it('fuelUseCompare explains liters with distance and the same days last month', async () => {
    const { fuelUseCompare } = await import('./economy');
    const now = new Date(2026, 2, 10);
    const trip = (id: string, date: string, liters: number, distanceKm: number, odometer: number) =>
      fill({ id, odometer, liters, cost: liters, tankFull: true, date, distanceKm });

    const shorter = fuelUseCompare(
      [trip('a', '2026-02-05', 39, 510, 1510), trip('b', '2026-03-05', 24, 320, 1830)],
      now,
    );
    expect(shorter).toMatchObject({
      liters: 24,
      previousLiters: 39,
      pct: -38,
      tone: 'down',
      direction: 'down',
      reason: 'distance',
      l100: 7.5,
      previousL100: 7.6,
      currentEnd: '2026-03-10',
      previousEnd: '2026-02-10',
    });

    const farther = fuelUseCompare(
      [trip('a', '2026-02-05', 39, 480, 1480), trip('b', '2026-03-05', 76, 920, 2400)],
      now,
    );
    expect(farther).toMatchObject({ pct: 95, tone: 'up', reason: 'distance' });

    const thirstier = fuelUseCompare(
      [trip('a', '2026-02-05', 41, 500, 1500), trip('b', '2026-03-05', 46.4, 510, 2010)],
      now,
    );
    expect(thirstier).toMatchObject({ pct: 13, tone: 'up', reason: 'rate', l100: 9.1, previousL100: 8.2 });

    const both = fuelUseCompare(
      [trip('a', '2026-02-05', 32, 400, 1400), trip('b', '2026-03-05', 60, 600, 2000)],
      now,
    );
    expect(both).toMatchObject({ pct: 88, reason: 'both', direction: 'up' });

    const savedByRate = fuelUseCompare(
      [trip('a', '2026-02-05', 40, 400, 1400), trip('b', '2026-03-05', 30, 500, 1900)],
      now,
    );
    expect(savedByRate).toMatchObject({ pct: -25, reason: 'rateDespiteDistance', direction: 'down' });

    const flat = fuelUseCompare(
      [trip('a', '2026-02-05', 10, 100, 1100), trip('b', '2026-03-05', 10.2, 100, 1200)],
      now,
    );
    expect(flat).toMatchObject({ tone: 'same', reason: null, direction: null });

    const clipped = fuelUseCompare(
      [
        trip('early', '2026-02-05', 39, 510, 1510),
        trip('late', '2026-02-20', 100, 100, 1610),
        trip('now', '2026-03-05', 24, 320, 1930),
      ],
      now,
    );
    expect(clipped).toMatchObject({ liters: 24, previousLiters: 39, reason: 'distance' });

    const fromOdometer = fuelUseCompare(
      [
        fill({ id: 'base', odometer: 1000, liters: 5, cost: 5, tankFull: true, date: '2026-01-01', distanceKm: 50 }),
        fill({ id: 'feb', odometer: 1400, liters: 30, cost: 30, tankFull: true, date: '2026-02-05' }),
        fill({ id: 'mar', odometer: 1700, liters: 20, cost: 20, tankFull: true, date: '2026-03-05' }),
      ],
      now,
    );
    expect(fromOdometer).toMatchObject({
      km: 300,
      previousKm: 400,
      reason: 'both',
      direction: 'down',
    });

    const noDistance = fuelUseCompare(
      [
        trip('a', '2026-02-05', 39, 510, 1000),
        fill({ id: 'b', odometer: 1000, liters: 24, cost: 24, tankFull: true, date: '2026-03-05' }),
      ],
      now,
    );
    expect(noDistance).toMatchObject({ liters: 24, previousLiters: 39, reason: null, l100: null });

    expect(fuelUseCompare([trip('b', '2026-03-05', 24, 320, 1830)], now)).toBeNull();

    const afterTheSameDay = fuelUseCompare(
      [trip('late', '2026-02-20', 39, 510, 1510), trip('now', '2026-03-05', 24, 320, 1830)],
      now,
    );
    expect(afterTheSameDay).toMatchObject({
      liters: 24,
      previousLiters: 39,
      km: 320,
      previousKm: 510,
      reason: null,
      direction: null,
      currentEnd: '2026-03-10',
      previousEnd: '2026-02-28',
    });

    const monthEnd = new Date(2026, 2, 31);
    const throughFebruary = fuelUseCompare(
      [trip('feb', '2026-02-28', 15, 100, 1100), trip('mar', '2026-03-31', 15, 100, 1200)],
      monthEnd,
    );
    expect(throughFebruary).toMatchObject({
      liters: 15,
      previousLiters: 15,
      tone: 'same',
      currentEnd: '2026-03-31',
      previousEnd: '2026-02-28',
    });
  });

  it('tankEconomyVsAvg compares latest to prior average', async () => {
    const { tankEconomyVsAvg } = await import('./economy');
    const fills = [
      fill({
        id: 'a',
        odometer: 10000,
        liters: 40,
        cost: 50,
        tankFull: true,
        distanceKm: 500,
        date: '2026-01-01',
      }),
      fill({
        id: 'b',
        odometer: 10500,
        liters: 40,
        cost: 50,
        tankFull: true,
        distanceKm: 500,
        date: '2026-02-01',
      }),
      fill({
        id: 'c',
        odometer: 11000,
        liters: 50,
        cost: 60,
        tankFull: true,
        distanceKm: 500,
        date: '2026-03-01',
      }),
    ];
    const worse = tankEconomyVsAvg(fills);
    expect(worse).not.toBeNull();
    expect(worse!.direction).toBe('worse');
    expect(worse!.baselineL100).toBeCloseTo(8, 5);
    expect(worse!.currentL100).toBeCloseTo(10, 5);

    const betterFills = [
      fills[0]!,
      fills[1]!,
      fill({
        id: 'ok',
        odometer: 11000,
        liters: 35,
        cost: 45,
        tankFull: true,
        distanceKm: 500,
        date: '2026-03-01',
      }),
    ];
    const better = tankEconomyVsAvg(betterFills);
    expect(better!.direction).toBe('better');
    expect(tankEconomyVsAvg(fills.slice(0, 2))).toBeNull();
  });

  it('efficiencyBelowBaseline fires when latest is ≥15% worse', async () => {
    const { efficiencyBelowBaseline } = await import('./economy');
    // Three per-fill segments: 8, 8, then 10 L/100 (= +25% vs baseline 8)
    const fills = [
      fill({
        id: 'a',
        odometer: 10000,
        liters: 40,
        cost: 50,
        tankFull: true,
        distanceKm: 500,
        date: '2026-01-01',
      }),
      fill({
        id: 'b',
        odometer: 10500,
        liters: 40,
        cost: 50,
        tankFull: true,
        distanceKm: 500,
        date: '2026-02-01',
      }),
      fill({
        id: 'c',
        odometer: 11000,
        liters: 50,
        cost: 60,
        tankFull: true,
        distanceKm: 500,
        date: '2026-03-01',
      }),
    ];
    const hit = efficiencyBelowBaseline(fills);
    expect(hit).not.toBeNull();
    expect(hit!.endId).toBe('c');
    expect(hit!.baselineL100).toBeCloseTo(8, 5);
    expect(hit!.lastL100).toBeCloseTo(10, 5);
    expect(hit!.pctWorse).toBeCloseTo(25, 5);

    expect(
      efficiencyBelowBaseline([
        fills[0]!,
        fills[1]!,
        fill({
          id: 'ok',
          odometer: 11000,
          liters: 41,
          cost: 50,
          tankFull: true,
          distanceKm: 500,
          date: '2026-03-01',
        }),
      ]),
    ).toBeNull();
    expect(efficiencyBelowBaseline(fills.slice(0, 2))).toBeNull();
  });
});

describe('odometer', () => {
  it('uses initial when no records', () => {
    expect(knownOdometer(12000, [], [])).toBe(12000);
  });

  it('recalculates after highest fill-up removed', () => {
    const fills = [
      fill({ id: 'a', odometer: 10000, liters: 40, cost: 50, tankFull: true }),
      fill({ id: 'b', odometer: 11000, liters: 40, cost: 50, tankFull: true }),
    ];
    expect(knownOdometer(9000, fills, [])).toBe(11000);
    expect(
      knownOdometer(
        9000,
        fills.filter((f) => f.id !== 'b'),
        [],
      ),
    ).toBe(10000);
  });
});

describe('dues', () => {
  it('marks due soon within 14 days and 500 km inclusive', () => {
    const today = '2026-06-01';
    const items = buildDueItems(
      {
        language: 'en',
        theme: 'dark',
        look: 'receipt',
        currency: 'EGP',
        unitSystem: 'metric',
        installBannerDismissed: false,
        remindersEnabled: true,
        licenseExpiry: '2026-06-15',
      },
      [
        {
          id: 'm1',
          type: 'oil',
          odometer: 10000,
          cost: 0,
          date: today,
          dueKm: 10500,
          createdAt: today,
          updatedAt: today,
        },
      ],
      10000,
      today,
    );
    expect(items.find((i) => i.id === 'license')?.status).toBe('dueSoon');
    expect(items.find((i) => i.id === 'maint-m1')?.status).toBe('dueSoon');
  });

  it('does not mark due soon just outside windows', () => {
    const today = '2026-06-01';
    const items = buildDueItems(
      {
        language: 'en',
        theme: 'dark',
        look: 'receipt',
        currency: 'EGP',
        unitSystem: 'metric',
        installBannerDismissed: false,
        remindersEnabled: true,
        licenseExpiry: '2026-06-16',
      },
      [
        {
          id: 'm1',
          type: 'oil',
          odometer: 10000,
          cost: 0,
          date: today,
          dueKm: 10501,
          createdAt: today,
          updatedAt: today,
        },
      ],
      10000,
      today,
    );
    expect(items.find((i) => i.id === 'license')?.status).toBe('future');
    expect(items.find((i) => i.id === 'maint-m1')?.status).toBe('future');
  });

  it('orders overdue before due soon', () => {
    const today = todayDateOnly(new Date(2026, 5, 1));
    const next = nextDueItem(
      buildDueItems(
        {
          language: 'en',
          theme: 'dark',
          look: 'receipt',
          currency: 'EGP',
          unitSystem: 'metric',
          installBannerDismissed: false,
          remindersEnabled: true,
          licenseExpiry: '2026-07-01',
          registrationExpiry: '2026-05-01',
        },
        [],
        0,
        today,
      ),
    );
    expect(next?.id).toBe('registration');
    expect(next?.status).toBe('overdue');
  });

  it('omits license and registration dues when reminders are off', () => {
    const items = buildDueItems(
      {
        language: 'en',
        theme: 'dark',
        look: 'receipt',
        currency: 'EGP',
        unitSystem: 'metric',
        installBannerDismissed: false,
        remindersEnabled: false,
        licenseExpiry: '2026-06-15',
        registrationExpiry: '2026-05-01',
      },
      [],
      0,
      '2026-06-01',
    );
    expect(items.some((i) => i.source === 'license')).toBe(false);
    expect(items.some((i) => i.source === 'registration')).toBe(false);
  });

  it('prefers car license dates over legacy settings', () => {
    const items = buildDueItems(
      {
        language: 'en',
        theme: 'dark',
        look: 'receipt',
        currency: 'EGP',
        unitSystem: 'metric',
        installBannerDismissed: false,
        remindersEnabled: true,
        licenseExpiry: '2026-06-15',
      },
      [],
      0,
      '2026-06-01',
      { licenseExpiry: '2026-06-20' },
    );
    expect(items.find((i) => i.id === 'license')?.dueDate).toBe('2026-06-20');
  });
});

describe('currencies', () => {
  it('labels EGP in English and Arabic', () => {
    expect(currencyLabel('EGP', 'en')).toMatch(/EGP/);
    expect(currencyLabel('EGP', 'ar')).toMatch(/EGP/);
    expect(currencyLabel('EGP', 'ar')).not.toBe('EGP');
  });

  it('says جنيه for EGP in an Arabic sentence', () => {
    expect(currencyWord('EGP', 'ar')).toBe('جنيه');
    expect(currencyWord('egp', 'ar')).toBe('جنيه');
    expect(currencyWord('EGP', 'en')).toBe('EGP');
    expect(currencyWord('SAR', 'ar')).toBe('SAR');
  });

  it('keeps the selected code in the list', () => {
    const opts = listCurrencyOptions('en', 'SAR');
    expect(opts.some((o) => o.value === 'SAR')).toBe(true);
    expect(opts[0]?.value).toBe('EGP');
  });

  it('rejects junk codes', () => {
    expect(validCurrency('EG')).toBe('EGP');
    expect(validCurrency('usd')).toBe('USD');
  });
});

describe('pdf lines', () => {
  it('keeps dates, signs, and latin codes in one left-to-right run', async () => {
    const { lineSpans } = await import('./pdf-theme');
    expect(lineSpans('الفترة: 2026-01-01 - 2026-10-05', true).map((s) => s.text)).toEqual([
      'الفترة: ',
      '01/01/2026 - 05/10/2026',
    ]);
    expect(lineSpans('زيت 5W-30', true).map((s) => s.text)).toEqual(['زيت ', '5W-30']);
    expect(lineSpans('حساس O2', true).map((s) => s.text)).toEqual(['حساس ', 'O2']);
    expect(lineSpans('0.00 ج.م  -100%', true).map((s) => s.text)).toEqual([
      '0.00',
      ' ج.م  ',
      '-100%',
    ]);
    expect(lineSpans('اتعمل ٥\u200f/١٠\u200f/٢٠٢٦', true).map((s) => s.text)).toEqual([
      'اتعمل ',
      '05/10/2026',
    ]);
  });

  it('flows a mixed line as inline runs so Arabic shapes and wraps', async () => {
    const { richLine } = await import('./pdf-theme');
    const line = richLine('السعر زاد 50 قرش النهاردة', true);
    // Columns used to cut shaping at every number and kill the line wrap.
    expect(line['columns']).toBeUndefined();
    expect((line['text'] as { text: string }[]).map((span) => span.text)).toEqual([
      'السعر زاد ',
      '50',
      ' قرش النهاردة',
    ]);
  });

  it('keeps Arabic on Cairo inside the English report', async () => {
    const { richLine } = await import('./pdf-theme');
    const line = richLine('Maintenance note: تم تغيير الزيت', false);
    const spans = line['text'] as { text: string; font: string; direction: string }[];
    const arabic = spans.find((span) => span.text.includes('تم'));
    expect(arabic).toMatchObject({ font: 'Cairo', direction: 'rtl' });
    expect(spans.find((span) => span.text.includes('Maintenance'))).toMatchObject({
      font: 'Roboto',
      direction: 'ltr',
    });
  });
});

describe('export history', () => {
  it('filters by grade and date range and builds csv/pdf', async () => {
    const { filterFillUps, fillUpsToCsv, fillUpsToPdf, formatFuelGradeLabel } =
      await import('./export-history');
    const rows = [
      fill({ id: 'a', odometer: 1000, liters: 40, cost: 50, tankFull: true, fuelGrade: 'diesel' }),
      fill({
        id: 'b',
        odometer: 1100,
        liters: 40,
        cost: 50,
        tankFull: true,
        fuelGrade: 'gasoline92',
        date: '2026-02-01',
      }),
    ];
    expect(filterFillUps(rows, { grade: 'diesel' }).map((f) => f.id)).toEqual(['a']);
    expect(filterFillUps(rows, { from: '2026-02-01' }).map((f) => f.id)).toEqual(['b']);
    expect(formatFuelGradeLabel('gasoline92')).toBe('92');
    expect(formatFuelGradeLabel('gasoline95')).toBe('95');
    expect(formatFuelGradeLabel('diesel')).toBe('diesel');
    const csv = fillUpsToCsv(rows);
    expect(csv).toContain('diesel');
    expect(csv).toContain(',92,');
    expect(csv).not.toContain('gasoline92');
    expect(csv).not.toContain('tankFull');
    const pdf = await fillUpsToPdf(rows, {
      title: 'Fill-up report',
      generated: 'Generated 2026-09-12',
      summary: 'Summary',
      entries: 'Entries',
      totalCost: 'Total cost',
      totalLiters: 'Total liters',
      totalKm: 'Total km',
      columnHeaders: [
        'date',
        'odometer',
        'liters',
        'cost',
        'unitPrice',
        'fuelGrade',
        'placeLabel',
        'note',
      ],
    });
    expect(pdf.size).toBeGreaterThan(100);
  }, 30_000);

  it('filters maintenance by type and builds csv/pdf', async () => {
    const { filterMaintenance, maintenanceToCsv, maintenanceToPdf, rangeBoundsForPreset } =
      await import('./export-history');
    const rows = [
      {
        id: 'm1',
        type: 'oil' as const,
        odometer: 1000,
        cost: 200,
        date: '2026-01-15',
        createdAt: '2026-01-15T00:00:00.000Z',
        updatedAt: '2026-01-15T00:00:00.000Z',
      },
      {
        id: 'm2',
        type: 'brakes' as const,
        odometer: 1100,
        cost: 400,
        date: '2026-03-01',
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
    ];
    expect(filterMaintenance(rows, { type: 'oil' }).map((m) => m.id)).toEqual(['m1']);
    expect(filterMaintenance(rows, { from: '2026-03-01' }).map((m) => m.id)).toEqual(['m2']);
    expect(maintenanceToCsv(rows)).toContain('brakes');
    expect(
      (
        await maintenanceToPdf(rows, {
          title: 'Maintenance report',
          generated: 'Generated 2026-09-12',
          summary: 'Summary',
          entries: 'Entries',
          totalCost: 'Total cost',
          columnHeaders: [
            'date',
            'type',
            'otherLabel',
            'odometer',
            'cost',
            'dueKm',
            'dueDate',
            'note',
            'centerName',
            'technicianName',
            'partBrand',
            'partCost',
            'laborCost',
          ],
        })
      ).size,
    ).toBeGreaterThan(100);
    expect(rangeBoundsForPreset('year', '2026-09-03')).toEqual({
      from: '2026-01-01',
      to: '2026-09-03',
    });
  }, 30_000);

  it('maintenance pdf lists the part name and keeps dates in order', async () => {
    const { maintenancePdfDoc } = await import('./export-history');
    const doc = maintenancePdfDoc(
      [
        {
          id: 'm1',
          type: 'other' as const,
          otherLabel: 'parts.exhaustComponents',
          odometer: 335349,
          cost: 20000,
          dueKm: 20000,
          dueDate: '2030-07-29',
          note: 'علبة البيئة',
          date: '2026-09-02',
          createdAt: '2026-09-02T00:00:00.000Z',
          updatedAt: '2026-09-02T00:00:00.000Z',
        },
      ],
      {
        title: 'تقرير الصيانة',
        generated: 'اتعمل 2026-10-05',
        summary: 'الملخص',
        entries: 'إجمالي السجلات',
        totalCost: 'إجمالي التكلفة لكل الشهور',
        avgCost: 'المتوسط',
        monthItems: 'إجمالي البنود',
        monthCost: 'إجمالي التكلفة',
        itemHeader: 'البند',
        rangeLabel: 'الفترة: 2026-01-01 - 2026-10-05',
        columnHeaders: [
          'التاريخ',
          'النوع',
          'وصف تاني',
          'العداد',
          'التكلفة',
          'استحقاق كم',
          'تاريخ الاستحقاق',
          'ملاحظة',
          'المركز',
          'الفني',
          'ماركة القطعة',
          'سعر القطعة',
          'المصنعية',
        ],
      },
      { rtl: true, labelFor: () => 'العادم' },
    );
    const json = JSON.stringify(doc);
    expect(doc['rtl']).toBeUndefined();
    expect(json).toContain('العادم');
    expect(json).toContain('علبة البيئة');
    expect(json).toContain('البند');
    expect(json).toContain('إجمالي السجلات');
    expect(json).toContain('إجمالي التكلفة لكل الشهور');
    expect(json).toContain('إجمالي البنود');
    expect(json).toContain('سبتمبر');
    expect(json).toContain('02/09/2026');
    expect(json).toContain('29/07/2030');
    expect(json).toContain('05/10/2026');
    expect(json).toContain('01/01/2026');
    expect(json).toContain('01/01/2026 - 05/10/2026');
    expect(json).not.toContain('parts.exhaustComponents');
    expect(json).not.toContain('2026-09-02');
    expect(json).not.toContain('2030/07/29');
    expect(json).toContain('#1c1a17');
    expect(json).not.toContain('#0b3d4a');
    expect(doc['pageOrientation']).toBe('portrait');
    const table = tablesWithColumns(doc, 10)[0];
    expect(table).toBeTruthy();
    // Row 0 is the month band (a repeated header row), row 1 the column header.
    const band = table?.body[0] ?? [];
    expect(JSON.stringify(band[0])).toContain('سبتمبر');
    const header = table?.body[1] ?? [];
    const data = table?.body[2] ?? [];
    const footer = table?.body[table.body.length - 1] ?? [];
    expect(JSON.stringify(header[0])).toContain('التاريخ');
    expect(JSON.stringify(header[1])).toContain('البند');
    expect(JSON.stringify(data[1])).toContain('العادم');
    expect(JSON.stringify(data[3])).toContain('20,000.00');
    expect(JSON.stringify(footer[3])).toContain('إجمالي التكلفة');
    expect(JSON.stringify(footer[3])).toContain('20,000.00');
    expect(JSON.stringify(footer[0])).toContain('إجمالي البنود');
    expect(table?.rtl).toBe(true);
    const { contentWidth } = await import('./pdf-theme');
    const widths = table?.widths ?? [];
    const pad = (table?.paddingLeft?.(0) ?? 0) + (table?.paddingRight?.(0) ?? 0);
    const sum = widths.reduce((total, width) => total + width, 0);
    expect(pad).toBeGreaterThanOrEqual(8);
    expect(Math.abs(sum + widths.length * pad - contentWidth())).toBeLessThan(0.2);
  });

  it('fill-up and maintenance pdfs share a portrait report and keep shop detail', async () => {
    const { fillUpsPdfDoc, maintenancePdfDoc } = await import('./export-history');
    const fillDoc = fillUpsPdfDoc(
      [
        fill({
          id: 'a',
          odometer: 1200,
          liters: 40,
          cost: 80,
          tankFull: true,
          fuelGrade: 'gasoline95',
          date: '2026-03-02',
          placeLabel: 'Nasr City',
          note: 'morning',
          unitPrice: 2,
          distanceKm: 180,
        }),
      ],
      {
        title: 'Fill-up report',
        generated: 'Generated 2026-09-12',
        summary: 'Summary',
        entries: 'Entries',
        totalCost: 'Total cost',
        totalLiters: 'Total liters',
        totalKm: 'Total km',
        avgPrice: 'Avg / L',
        columnHeaders: [
          'Date',
          'Odometer',
          'Liters',
          'Cost',
          'Unit price',
          'Fuel grade',
          'Place',
          'Note',
        ],
      },
      { totalKm: 180, km: 'km', liters: 'L' },
    );
    const fillJson = JSON.stringify(fillDoc);
    expect(fillDoc['pageOrientation']).toBe('portrait');
    expect(fillJson).toContain('Nasr City');
    expect(fillJson).toContain('morning');
    expect(fillJson).toContain('02/03/2026');
    expect(fillJson).toContain('95');
    expect(fillJson).not.toContain('2026-03-02');

    const maint = maintenancePdfDoc(
      [
        {
          id: 'm1',
          type: 'other' as const,
          otherLabel: 'pads',
          odometer: 5000,
          cost: 900,
          date: '2026-04-01',
          createdAt: '2026-04-01T00:00:00.000Z',
          updatedAt: '2026-04-01T00:00:00.000Z',
          centerName: 'El Nasr',
          technicianName: 'Omar',
          partBrand: 'Bosch',
          partModel: 'Quiet',
          partNumber: 'HX-QUIET',
          partCost: 600,
          laborCost: 300,
          recordType: 'replacement',
          condition: 'fair',
          currency: 'EGP',
          measurements: [{ type: 'brakePadMm', value: 4, unit: 'mm' }],
          note: 'front axle',
        },
      ],
      {
        title: 'Maintenance report',
        generated: 'Generated 2026-09-12',
        summary: 'Summary',
        entries: 'Entries',
        totalCost: 'Total cost',
        avgCost: 'Average',
        columnHeaders: [
          'date',
          'type',
          'other',
          'odo',
          'cost',
          'Due km',
          'Due date',
          'Note',
          'Center',
          'Technician',
          'Brand',
          'Part cost',
          'Labor',
        ],
      },
    );
    const maintJson = JSON.stringify(maint);
    expect(maintJson).toContain('El Nasr');
    expect(maintJson).toContain('Omar');
    expect(maintJson).toContain('Bosch');
    expect(maintJson).not.toContain('Quiet');
    expect(maintJson).not.toContain('HX-QUIET');
    expect(maintJson).not.toContain('Replacement');
    expect(maintJson).toContain('front axle');
    expect(maintJson).toContain('EGP');
    expect(maintJson).toContain('900.00');
    expect(maint['pageOrientation']).toBe('portrait');
  });
});

function tablesWithColumns(
  node: unknown,
  columns: number,
  found: {
    rtl?: boolean;
    body: unknown[][];
    widths?: number[];
    paddingLeft?: (i: number) => number;
    paddingRight?: (i: number) => number;
  }[] = [],
): {
  rtl?: boolean;
  body: unknown[][];
  widths?: number[];
  paddingLeft?: (i: number) => number;
  paddingRight?: (i: number) => number;
}[] {
  if (!node || typeof node !== 'object') {
    return found;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      tablesWithColumns(item, columns, found);
    }
    return found;
  }
  const record = node as {
    table?: { rtl?: boolean; body?: unknown[][]; widths?: number[] };
    layout?: {
      paddingLeft?: (i: number) => number;
      paddingRight?: (i: number) => number;
    };
  };
  const body = record.table?.body;
  if (body?.[0]?.length === columns && record.table) {
    found.push({
      rtl: record.table.rtl,
      body,
      widths: record.table.widths,
      paddingLeft: record.layout?.paddingLeft,
      paddingRight: record.layout?.paddingRight,
    });
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') {
      tablesWithColumns(value, columns, found);
    }
  }
  return found;
}

describe('holidays', () => {
  it('nudges when due soon overlaps holiday window', async () => {
    const { dueHolidayNudge, parsePublicHolidays } = await import('./holidays');
    const holidays = parsePublicHolidays([{ date: '2026-06-07', localName: 'Eid' }]);
    expect(dueHolidayNudge('2026-06-10', holidays, '2026-06-01')?.localName).toBe('Eid');
    expect(dueHolidayNudge('2026-08-01', holidays, '2026-06-01')).toBeNull();
  }, 15_000);

  it('picks first overlapping due date', async () => {
    const { firstDueHolidayNudge, parsePublicHolidays } = await import('./holidays');
    const holidays = parsePublicHolidays([{ date: '2026-06-07', localName: 'Eid' }]);
    expect(
      firstDueHolidayNudge(['2026-08-01', '2026-06-10'], holidays, '2026-06-01')?.localName,
    ).toBe('Eid');
  });
});

describe('insights series', () => {
  it('builds economy trend from odometer gaps without a full tank', async () => {
    const { costPerKmTrend, economyTrend } = await import('./insights');
    const fills = [
      fill({ id: 'a', odometer: 1000, liters: 40, cost: 80, tankFull: false, date: '2026-01-02' }),
      fill({ id: 'b', odometer: 1200, liters: 30, cost: 60, tankFull: false, date: '2026-02-02' }),
      fill({ id: 'c', odometer: 1500, liters: 36, cost: 90, tankFull: false, date: '2026-03-02' }),
    ];
    expect(economyTrend(fills, {})).toEqual([
      { value: 15, date: '2026-02-02' },
      { value: 12, date: '2026-03-02' },
    ]);
    expect(costPerKmTrend(fills, {})).toEqual([
      { value: 0.3, date: '2026-02-02' },
      { value: 0.3, date: '2026-03-02' },
    ]);
  });

  it('builds economy trend from tank-full segments', async () => {
    const { economyTrend } = await import('./insights');
    const trend = economyTrend(
      [
        fill({ id: 'a', odometer: 1000, liters: 50, cost: 70, tankFull: true }),
        fill({ id: 'b', odometer: 1200, liters: 45, cost: 65, tankFull: true }),
      ],
      {},
    );
    expect(trend).toEqual([{ value: 22.5, date: '2026-01-01' }]);
  });

  it('builds economy and cost trends from distance without a full tank', async () => {
    const { costPerKmTrend, economyTrend } = await import('./insights');
    const fills = [
      fill({
        id: 'a',
        odometer: 1000,
        liters: 40,
        cost: 100,
        tankFull: false,
        distanceKm: 200,
        date: '2026-01-04',
      }),
      fill({
        id: 'b',
        odometer: 1250,
        liters: 30,
        cost: 90,
        tankFull: false,
        distanceKm: 250,
        date: '2026-02-04',
      }),
    ];
    expect(economyTrend(fills, {})).toEqual([
      { value: 20, date: '2026-01-04' },
      { value: 12, date: '2026-02-04' },
    ]);
    expect(costPerKmTrend(fills, {})).toEqual([
      { value: 0.5, date: '2026-01-04' },
      { value: 0.36, date: '2026-02-04' },
    ]);
  });

  it('builds distance, price, and station charts without a full tank', async () => {
    const { distanceByMonth, placeSpendShare, unitPriceTrend } = await import('./insights');
    const fills = [
      fill({
        id: 'a',
        odometer: 1000,
        liters: 40,
        cost: 80,
        tankFull: false,
        date: '2026-01-02',
        placeLabel: 'Shell',
        unitPrice: 2,
      }),
      fill({
        id: 'b',
        odometer: 1200,
        liters: 30,
        cost: 90,
        tankFull: false,
        date: '2026-02-02',
        placeLabel: 'Total',
      }),
      fill({
        id: 'c',
        odometer: 1500,
        liters: 20,
        cost: 40,
        tankFull: false,
        date: '2026-02-20',
        placeLabel: 'Shell',
      }),
    ];
    expect(distanceByMonth(fills, {})).toEqual([{ month: '2026-02', value: 500 }]);
    expect(unitPriceTrend(fills, {})).toEqual([
      { value: 2, date: '2026-01-02' },
      { value: 3, date: '2026-02-02' },
      { value: 2, date: '2026-02-20' },
    ]);
    expect(placeSpendShare(fills, {})).toEqual([
      { label: 'Shell', cost: 120 },
      { label: 'Total', cost: 90 },
    ]);
  });

  it('groups fuel grade cost share for the period', async () => {
    const { fuelGradeCostShare } = await import('./insights');
    const share = fuelGradeCostShare(
      [
        fill({
          id: 'a',
          odometer: 1000,
          liters: 40,
          cost: 80,
          tankFull: true,
          fuelGrade: 'diesel',
        }),
        fill({
          id: 'b',
          odometer: 1100,
          liters: 40,
          cost: 40,
          tankFull: true,
          fuelGrade: 'gasoline92',
          date: '2026-02-01',
        }),
        fill({ id: 'c', odometer: 1200, liters: 40, cost: 20, tankFull: true, date: '2026-02-15' }),
      ],
      {},
    );
    expect(share).toEqual([
      { grade: 'diesel', cost: 80 },
      { grade: 'gasoline92', cost: 40 },
      { grade: 'unknown', cost: 20 },
    ]);
    expect(
      fuelGradeCostShare(
        [
          fill({ id: 'a', odometer: 1000, liters: 10, cost: 80, tankFull: true, date: '2026-01-02' }),
          fill({ id: 'b', odometer: 1100, liters: 10, cost: 40, tankFull: true, date: '2026-03-02' }),
        ],
        { from: '2026-02-01', to: '2026-03-31' },
      ),
    ).toEqual([{ grade: 'unknown', cost: 40 }]);
  });
});

describe('remote parsers', () => {
  it('parses REST Countries currencies', async () => {
    const { parseRestCountries } = await import('../data/remote');
    const currencies = parseRestCountries([
      { flag: '🇪🇬', currencies: { EGP: { name: 'Egyptian pound' } } },
    ]);
    expect(currencies[0]?.code).toBe('EGP');
    expect(currencies[0]?.flag).toBe('🇪🇬');
  });
});

describe('backup version', () => {
  it('keeps backup version and IDB version as separate constants', async () => {
    const { BACKUP_VERSION, DB_VERSION } = await import('../core/config');
    expect(BACKUP_VERSION).toBe(8);
    // v9 adds revisions, exported in backup format v8.
    expect(DB_VERSION).toBe(9);
  });
});

describe('maintenance fields', () => {
  it('normalizes extras, custom types, and part/labor sum', () => {
    runMaintenanceFieldsSelfCheck();
  });
});

describe('phase2', () => {
  it('country, weather, openvan, overpass, intervals', async () => {
    const { runPhase2SelfCheck } = await import('./phase2.check');
    runPhase2SelfCheck();
  });
});

describe('i18n parity', () => {
  it('keeps EN and AR keys aligned', async () => {
    const { en } = await import('../i18n/en');
    const { ar } = await import('../i18n/ar');
    const enKeys = Object.keys(en).sort();
    const arKeys = Object.keys(ar).sort();
    expect(arKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(ar[key as keyof typeof ar].trim().length).toBeGreaterThan(0);
    }
  });
});

describe('part labels', () => {
  it('translates stored part keys and keeps custom Arabic names', async () => {
    const { historyTypeLabel, maintenanceRecordLabel } = await import('./part-name');
    const t = (key: string) => (key === 'parts.shockStrut' ? 'المساعد' : key);
    expect(
      maintenanceRecordLabel(
        { type: 'other', otherLabel: 'parts.shockStrut', partDefinitionId: 'sys-shock-strut' },
        [{ id: 'sys-shock-strut', labelKey: 'parts.shockStrut' }],
        t,
      ),
    ).toBe('المساعد');
    expect(maintenanceRecordLabel({ type: 'other', otherLabel: 'كاوتش ميزان' }, [], t)).toBe(
      'كاوتش ميزان',
    );
    expect(
      historyTypeLabel('custom:parts.airFilter', (key) =>
        key === 'parts.airFilter' ? 'فلتر الهواء' : key,
      ),
    ).toBe('فلتر الهواء');
    expect(historyTypeLabel('custom:كاوتش ميزان', t)).toBe('كاوتش ميزان');
    expect(historyTypeLabel('oil', (key) => (key === 'maintenance.type.oil' ? 'زيت' : key))).toBe(
      'زيت',
    );
    const { dueItemLabel } = await import('./part-name');
    expect(
      dueItemLabel(
        { labelKey: 'maintenance.type.other', maintenanceId: 'm1' },
        [{ id: 'm1', type: 'other', partDefinitionId: 'sys-shock-strut' }],
        [{ id: 'sys-shock-strut', labelKey: 'parts.shockStrut' }],
        t,
      ),
    ).toBe('المساعد');
  });
});

describe('report brief', () => {
  it('sums in-period fuel and rounds the spend mix', async () => {
    const { buildReportBrief } = await import('./smart-reports');
    const brief = buildReportBrief({
      period: { id: 'p', carId: 'c', startDate: '2026-02-01' },
      fills: [
        fill({
          id: 'in',
          odometer: 1100,
          liters: 10,
          cost: 40,
          tankFull: true,
          date: '2026-02-02',
          distanceKm: 120,
        }),
        fill({
          id: 'out',
          odometer: 900,
          liters: 99,
          cost: 200,
          tankFull: true,
          date: '2026-01-01',
          distanceKm: 400,
        }),
      ],
      maintenance: [
        {
          id: 'm1',
          type: 'oil',
          odometer: 1100,
          date: '2026-03-01',
          createdAt: '2026-03-01T00:00:00.000Z',
          updatedAt: '2026-03-01T00:00:00.000Z',
        },
        {
          id: 'm0',
          type: 'oil',
          odometer: 100,
          date: '2025-01-01',
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      totals: { fuel: 40, maintenance: 60, breakdowns: 0, other: 0, total: 100 },
    });
    expect(brief.liters).toBe(10);
    expect(brief.fillCount).toBe(1);
    expect(brief.distanceKm).toBe(120);
    expect(brief.maintCount).toBe(1);
    expect(brief.mix.map((slice) => [slice.key, slice.pct])).toEqual([
      ['fuel', 40],
      ['maintenance', 60],
    ]);
  });

  it('counts a symptom only when it shows up twice', async () => {
    const { recurringBreakdownCount } = await import('./smart-reports');
    const row = (id: string, symptom: string) => ({
      id,
      carId: 'c',
      symptom,
      repairCost: 1,
      odometer: 1,
      date: '2026-02-01',
      category: 'mechanical' as const,
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    });
    expect(recurringBreakdownCount([row('a', 'صوت'), row('b', 'صوت'), row('c', 'تاني')])).toBe(2);
    expect(recurringBreakdownCount([row('a', 'صوت')])).toBe(0);
  });
});

describe('look packs', () => {
  it('defaults to receipt and lists all looks', async () => {
    const { DEFAULT_LOOK, LOOKS } = await import('./models');
    expect(DEFAULT_LOOK).toBe('receipt');
    expect([...LOOKS]).toEqual([
      'receipt',
      'skeuo',
      'neu',
      'glass',
      'spatial',
      'neo',
      'aurora',
      'plasma',
    ]);
  });
});
