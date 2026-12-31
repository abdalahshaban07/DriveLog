import { describe, expect, it } from 'vitest';
import { ar } from '../i18n/ar';
import type { Breakdown, DueItem, FillUp, Maintenance } from './models';
import { pageLineFact, pageLineFacts, pageLineSentence, type PageLineBag } from './page-line';

function fill(
  partial: Partial<FillUp> & Pick<FillUp, 'id' | 'odometer' | 'liters' | 'cost'>,
): FillUp {
  return {
    date: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    distanceKm: 500,
    ...partial,
  };
}

function maint(partial: Partial<Maintenance> & Pick<Maintenance, 'id' | 'type'>): Maintenance {
  return {
    odometer: 1000,
    date: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function due(partial: Partial<DueItem> & Pick<DueItem, 'id' | 'labelKey' | 'status'>): DueItem {
  return { source: 'maintenance', ...partial };
}

function bag(partial: Partial<PageLineBag> = {}): PageLineBag {
  return {
    today: '2026-10-10',
    currency: 'EGP',
    fills: [],
    maintenance: [],
    breakdowns: [],
    dues: [],
    upcoming: [],
    health: [],
    odometer: 0,
    reportFuel: 0,
    reportMaint: 0,
    reportTotal: 0,
    budgetRemaining: null,
    labelDue: (item) => item.labelKey,
    labelMaint: (row) => row.type,
    ...partial,
  };
}

/** Every two weeks up to 2026-01-29: five fills at 8 L/100 km, then five that burn `liters`. */
const steppedFills = (liters: number) =>
  Array.from({ length: 10 }, (_, i) =>
    fill({
      id: `f${i}`,
      odometer: 10000 + i * 500,
      liters: i < 5 ? 40 : liters,
      cost: 50,
      date: new Date(Date.UTC(2026, 0, 29 - (9 - i) * 14)).toISOString().slice(0, 10),
    }),
  );
const worseFills = steppedFills(50);
const flatFills = steppedFills(40);

describe('pageLineFact', () => {
  it('hides home when the log has nothing to say', () => {
    expect(pageLineFact('home', bag())).toBeNull();
  });

  it('keeps a dashboard line when consumption is in the usual range', () => {
    expect(pageLineFact('home', bag({ fills: flatFills }))).toEqual({ id: 'homeFlat' });
  });

  it('says another true thing on Home each time the app opens', () => {
    const full = bag({
      today: '2026-02-08',
      odometer: 14500,
      fills: worseFills,
      dues: [due({ id: 'oil', labelKey: 'oil', status: 'dueSoon', dueKm: 14820 })],
      maintenance: [maint({ id: 'm', type: 'oil', date: '2025-11-01' })],
      tireCheckedOn: '2025-12-01',
      labelDue: () => 'الزيت',
    });
    const said = [0, 1, 2, 3, 4, 5].map((turn) => pageLineFact('home', full, turn));
    expect(said).toEqual([
      { id: 'homeDueKm', label: 'الزيت', km: 320 },
      { id: 'homeUse', pct: 25 },
      { id: 'fuelCadence', interval: 14, days: 10 },
      { id: 'pretripTires' },
      { id: 'passport', months: 3 },
      { id: 'homeDueKm', label: 'الزيت', km: 320 },
    ]);
  });

  it('counts what is left of the next due item, or how late it is', () => {
    const line = (item: Partial<DueItem>) => {
      const fact = pageLineFact(
        'home',
        bag({
          odometer: 45540,
          dues: [due({ id: 'x', labelKey: 'x', status: 'dueSoon', ...item })],
          labelDue: () => 'الرخصة',
        }),
      )!;
      return { fact, text: pageLineSentence(fact, 'ar') };
    };
    expect(line({ dueKm: 45500 }).fact).toEqual({ id: 'homeOverKm', label: 'الرخصة', km: 40 });
    expect(line({ dueDate: '2026-10-12' }).text.params).toEqual({
      label: 'الرخصة',
      days: 'يومين',
    });
    expect(line({ dueDate: '2026-10-05' }).fact).toEqual({
      id: 'homeOverDays',
      label: 'الرخصة',
      days: 5,
    });
    // Far in km, close in days: the days are what matters.
    expect(line({ dueKm: 52000, dueDate: '2026-10-13' }).fact.id).toBe('homeDueDays');
    expect(line({ dueDate: '2026-10-10' }).fact).toEqual({ id: 'homeDue', label: 'الرخصة' });
  });

  it('does not say nothing is urgent next to something that is', () => {
    const calm = bag({
      dues: [due({ id: 'l', labelKey: 'l', status: 'dueSoon', dueDate: '2026-10-20' })],
      health: [{ label: 'بوجيهات', urgency: 'later', remainingKm: 9000 }],
    });
    expect(pageLineFact('home', calm, 1)?.id).toBe('homeDueDays');
    expect(pageLineFact('home', { ...calm, dues: [] })?.id).toBe('healthNextKm');
  });

  it('says consumption on fuel when the latest tank is worse, not a price', () => {
    expect(pageLineFact('fuel', bag({ fills: worseFills }))).toEqual({ id: 'fuelUse' });
    const sentence = pageLineSentence({ id: 'fuelUse' }, 'ar');
    expect(sentence.key).toBe('pageLine.fuelUse');
  });

  it('uses fill cadence when consumption is not worse', () => {
    expect(pageLineFact('fuel', bag({ fills: flatFills, today: '2026-02-08' }))).toEqual({
      id: 'fuelCadence',
      interval: 14,
      days: 10,
    });
    expect(pageLineFact('fuel', bag({ fills: flatFills.slice(0, 1) }))).toBeNull();
  });

  it('keeps the Egypt station line free of a price comparison', () => {
    expect(pageLineFact('around', bag({ currency: 'EGP' }))).toEqual({ id: 'aroundEg' });
    expect(pageLineFact('around', bag({ currency: 'USD' }))).toEqual({ id: 'aroundNear' });
    expect(pageLineSentence({ id: 'aroundEg' }, 'en').key).toBe('pageLine.aroundEg');
    expect(ar['pageLine.aroundEg']).not.toMatch(/أغلى/);
    expect(ar['pageLine.fuelUse']).not.toMatch(/أغلى|سعر/);
  });

  it('pairs two close services and hides a distant pair', () => {
    const close = pageLineFact(
      'maintenance',
      bag({
        maintenance: [
          maint({ id: '1', type: 'oil', dueKm: 10000 }),
          maint({ id: '2', type: 'brakes', dueKm: 11000 }),
        ],
      }),
    );
    expect(close).toEqual({ id: 'maintPair', a: 'oil', b: 'brakes' });
    const far = pageLineFacts(
      'maintenance',
      bag({
        maintenance: [
          maint({ id: '1', type: 'oil', dueKm: 10000 }),
          maint({ id: '2', type: 'brakes', dueKm: 20000 }),
        ],
      }),
    );
    expect(far.map((fact) => fact.id)).not.toContain('maintPair');
  });

  it('names a repeated breakdown shop', () => {
    const rows: Breakdown[] = [
      {
        id: '1',
        carId: 'c',
        symptom: 'صوت فرامل',
        repairCost: 10,
        odometer: 1,
        date: '2026-01-01',
        shopName: 'ورشة النور',
        category: 'mechanical',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: '2',
        carId: 'c',
        symptom: 'صوت فرامل',
        repairCost: 10,
        odometer: 2,
        date: '2026-04-01',
        category: 'mechanical',
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ];
    expect(pageLineFact('breakdowns', bag({ breakdowns: rows }))).toEqual({
      id: 'breakdown',
      shop: 'ورشة النور',
    });
    expect(pageLineFact('breakdowns', bag({ breakdowns: rows.slice(0, 1) }))).toBeNull();
  });

  it('says insurance only when it ends before the license', () => {
    expect(
      pageLineFact('vault', bag({ insuranceExpiry: '2026-11-01', licenseExpiry: '2027-01-01' })),
    ).toEqual({ id: 'vault' });
    expect(
      pageLineFact('vault', bag({ insuranceExpiry: '2027-06-01', licenseExpiry: '2027-01-01' })),
    ).toBeNull();
  });

  it('mentions the oil budget only while the cap remains and oil is due', () => {
    const oil = [due({ id: 'oil', labelKey: 'maintenance.type.oil', status: 'dueSoon' })];
    expect(pageLineFact('budget', bag({ budgetRemaining: 200, dues: oil }))).toEqual({
      id: 'budget',
    });
    const spent = pageLineFacts('budget', bag({ budgetRemaining: 0, dues: oil }));
    expect(spent.map((fact) => fact.id)).toEqual(['homeDue']);
    expect(pageLineFact('budget', bag({ budgetRemaining: 200 }))).toBeNull();
  });

  it('counts every due-soon row the coming-up page shows', () => {
    expect(
      pageLineFact(
        'upcoming',
        bag({
          upcoming: [
            { label: 'زيت المحرك', status: 'overdue' },
            { label: 'الفرامل', status: 'dueSoon' },
            { label: 'الرخصة', status: 'dueSoon' },
          ],
        }),
      ),
    ).toEqual({ id: 'upcoming', count: 3, name: 'زيت المحرك' });
  });

  it('pairs an overdue service with a due-soon one even when one is by km', () => {
    expect(
      pageLineFact(
        'maintenance',
        bag({
          odometer: 1000,
          maintenance: [
            maint({ id: '1', type: 'oil', dueKm: 1000 }),
            maint({ id: '2', type: 'brakes', dueDate: '2026-10-20' }),
          ],
        }),
      ),
    ).toEqual({ id: 'maintPair', a: 'oil', b: 'brakes' });
  });

  it('hides passport until a service is at least a month old', () => {
    expect(
      pageLineFact(
        'passport',
        bag({ maintenance: [maint({ id: '1', type: 'oil', date: '2026-06-01' })] }),
      ),
    ).toEqual({ id: 'passport', months: 4 });
    expect(pageLineFact('passport', bag())).toBeNull();
    expect(
      pageLineFact(
        'passport',
        bag({ maintenance: [maint({ id: '1', type: 'oil', date: '2026-09-10' })] }),
      ),
    ).toEqual({ id: 'passportOne' });
  });

  it('credits a month rise to maintenance only when it beats fuel', () => {
    expect(
      pageLineFact(
        'charts',
        bag({
          today: '2026-10-10',
          fills: [
            fill({
              id: 'j',
              odometer: 1,
              liters: 10,
              cost: 100,
              date: '2026-07-02',
            }),
            fill({
              id: 'a',
              odometer: 2,
              liters: 10,
              cost: 50,
              date: '2026-08-02',
            }),
          ],
          maintenance: [maint({ id: 'm', type: 'brakes', date: '2026-08-15', cost: 400 })],
        }),
      ),
    ).toEqual({ id: 'charts', month: '2026-08' });
  });

  it('names a maintenance rise only inside the charts filter', () => {
    const data = {
      today: '2026-10-10',
      fills: [
        fill({ id: 'j', odometer: 1000, distanceKm: 100, liters: 10, cost: 100, date: '2026-07-02' }),
        fill({ id: 'a', odometer: 1100, liters: 10, cost: 50, date: '2026-08-02' }),
        fill({ id: 'o', odometer: 1200, liters: 10, cost: 40, date: '2026-10-02' }),
      ],
      maintenance: [maint({ id: 'm', type: 'brakes', date: '2026-08-15', cost: 400 })],
    };
    expect(pageLineFact('charts', bag(data))).toEqual({ id: 'charts', month: '2026-08' });
    expect(
      pageLineFact('charts', bag({ ...data, chartsFrom: '2026-10-01', chartsTo: '2026-10-10' })),
    ).not.toMatchObject({ id: 'charts' });
    expect(
      pageLineFact('charts', bag({ ...data, chartsFrom: '2026-01-01', chartsTo: '2026-10-10' })),
    ).toEqual({ id: 'charts', month: '2026-08' });
    expect(pageLineFact('charts', bag({ ...data, chartsFrom: '', chartsTo: '' }))).toEqual({
      id: 'charts',
      month: '2026-08',
    });
    expect(
      pageLineFact(
        'charts',
        bag({
          ...data,
          chartsFrom: '2026-10-01',
          chartsTo: '2026-10-10',
          maintenance: [
            maint({ id: 'm', type: 'brakes', date: '2026-08-15', cost: 400 }),
            maint({ id: 'oct', type: 'oil', date: '2026-10-04', cost: 900 }),
          ],
        }),
      ),
    ).toEqual({ id: 'charts', month: '2026-10' });
  });

  it('names the overdue item on health and still names the next part when nothing is urgent', () => {
    expect(pageLineFact('health', bag())).toBeNull();
    expect(
      pageLineFact('health', bag({ upcoming: [{ label: 'الكاوتش', status: 'future' }] })),
    ).toEqual({ id: 'healthNext', name: 'الكاوتش' });
    expect(
      pageLineFact(
        'health',
        bag({
          upcoming: [{ label: 'فلتر التكييف', status: 'future', remainingKm: 3168 }],
        }),
      ),
    ).toEqual({ id: 'healthNextKm', name: 'فلتر التكييف', km: 3168 });
    expect(
      pageLineFact(
        'health',
        bag({
          upcoming: [{ label: 'الرخصة', status: 'future', dueDate: '2027-04-01' }],
        }),
      ),
    ).toEqual({ id: 'healthNextDate', name: 'الرخصة', date: '2027-04-01' });
    expect(
      pageLineFact(
        'health',
        bag({
          health: [
            { label: 'زيت المحرك', urgency: 'later', remainingKm: 8000 },
            { label: 'فلتر التكييف', urgency: 'later', remainingKm: 3168, dueDate: '2027-06-01' },
          ],
        }),
      ),
    ).toEqual({ id: 'healthNextKm', name: 'فلتر التكييف', km: 3168 });
    expect(
      pageLineFact(
        'health',
        bag({
          health: [
            { label: 'فلتر التكييف', urgency: 'overdue' },
            { label: 'البطارية', urgency: 'dueSoon' },
          ],
        }),
      ),
    ).toEqual({ id: 'healthOver', name: 'فلتر التكييف' });
    const calm = pageLineSentence({ id: 'healthNextKm', name: 'فلتر التكييف', km: 3168 }, 'ar');
    expect(calm.key).toBe('pageLine.healthNextKm');
    expect(ar['pageLine.healthNextKm']).toBe(
      'مفيش حاجة مستعجلة. أقرب متابعة {name}، فاضل {km} كم.',
    );
    expect(ar['pageLine.healthNext']).toContain('{name}');
    expect(ar['pageLine.healthNextKm']).not.toMatch(/\d/);
    expect(
      pageLineFact('health', bag({ upcoming: [{ label: 'زيت المحرك', status: 'overdue' }] })),
    ).toEqual({ id: 'healthOver', name: 'زيت المحرك' });
    expect(
      pageLineFact(
        'health',
        bag({
          upcoming: [
            { label: 'زيت المحرك', status: 'overdue' },
            { label: 'الفرامل', status: 'overdue' },
            { label: 'الرخصة', status: 'dueSoon' },
          ],
        }),
      ),
    ).toEqual({ id: 'healthOverCount', count: 2, name: 'زيت المحرك' });
    expect(
      pageLineFact('health', bag({ upcoming: [{ label: 'الفرامل', status: 'dueSoon' }] })),
    ).toEqual({ id: 'healthSoon', name: 'الفرامل' });
    expect(
      pageLineFact(
        'health',
        bag({
          upcoming: [
            { label: 'الفرامل', status: 'dueSoon' },
            { label: 'الرخصة', status: 'dueSoon' },
          ],
        }),
      ),
    ).toEqual({ id: 'healthSoonCount', count: 2, name: 'الفرامل' });
    expect(pageLineSentence({ id: 'healthOver', name: 'زيت المحرك' }, 'ar').key).toBe(
      'pageLine.healthOver',
    );
    expect(ar['pageLine.healthOver']).toBe('{name} متأخر.');
  });

  it('follows the fuel log filters', () => {
    const period = 'آخر ٣ شهور';
    const lens = { from: '2026-08-01', to: '2026-10-10', period };
    const priced = [
      fill({
        id: 'old',
        odometer: 1,
        liters: 10,
        cost: 100,
        date: '2026-07-15',
        fuelGrade: 'gasoline92',
      }),
      fill({
        id: 'now',
        odometer: 2,
        liters: 10,
        cost: 300,
        date: '2026-09-15',
        fuelGrade: 'gasoline92',
      }),
    ];
    expect(pageLineFact('fuelLog', bag({ fills: priced, lens }))).toEqual({
      id: 'fuelLogCost',
      period,
      dir: 'up',
    });
    expect(
      pageLineFact('fuelLog', bag({ fills: priced, lens: { ...lens, from: '', to: '' } })),
    ).toEqual({ id: 'fuelLogCount', period, count: 2, liters: 20 });
    expect(pageLineFact('fuelLog', bag({ lens }))).toBeNull();
    expect(
      pageLineFact(
        'fuelLog',
        bag({
          lens: { ...lens, grade: 'gasoline95', gradeLabel: '٩٥' },
          labelGrade: (grade) => (grade === 'gasoline92' ? '٩٢' : grade),
          fills: [
            fill({
              id: 'a95',
              odometer: 1,
              liters: 20,
              cost: 400,
              date: '2026-09-01',
              fuelGrade: 'gasoline95',
            }),
            fill({
              id: 'a92',
              odometer: 2,
              liters: 40,
              cost: 560,
              date: '2026-09-02',
              fuelGrade: 'gasoline92',
            }),
          ],
        }),
      ),
    ).toEqual({ id: 'fuelLogGrade', grade: '٩٥', other: '٩٢', dir: 'up' });
    expect(
      pageLineFact(
        'fuelLog',
        bag({
          lens: { ...lens, energy: 'charge' },
          charges: [
            {
              id: 'c1',
              carId: 'c',
              odometer: 1,
              kWh: 10,
              cost: 40,
              date: '2026-09-01',
              createdAt: '2026-09-01T00:00:00.000Z',
              updatedAt: '2026-09-01T00:00:00.000Z',
            },
            {
              id: 'c2',
              carId: 'c',
              odometer: 2,
              kWh: 12,
              cost: 50,
              date: '2026-09-20',
              createdAt: '2026-09-20T00:00:00.000Z',
              updatedAt: '2026-09-20T00:00:00.000Z',
            },
          ],
        }),
      ),
    ).toEqual({ id: 'fuelLogCharge', period, count: 2, kwh: 22 });
  });

  it('limits fuel cadence to the selected grade', () => {
    const graded = flatFills.map((row) => ({ ...row, fuelGrade: 'gasoline95' as const }));
    expect(
      pageLineFact(
        'fuel',
        bag({ fills: graded, today: '2026-02-08', lens: { grade: 'gasoline95' } }),
      ),
    ).toEqual({ id: 'fuelCadence', interval: 14, days: 10 });
    expect(
      pageLineFact(
        'fuel',
        bag({ fills: graded, today: '2026-02-08', lens: { grade: 'gasoline92' } }),
      ),
    ).toBeNull();
  });

  it('follows the maintenance log filters', () => {
    const period = 'آخر ٣ شهور';
    const lens = { from: '2026-08-01', to: '2026-10-10', period };
    const rows = [
      maint({ id: 'oil-old', type: 'oil', date: '2026-06-01', cost: 50 }),
      maint({ id: 'oil-now', type: 'oil', date: '2026-09-01', cost: 400 }),
      maint({ id: 'brakes', type: 'brakes', date: '2026-09-02', cost: 100 }),
    ];
    expect(pageLineFact('maintLog', bag({ maintenance: rows, lens }))).toEqual({
      id: 'maintLogTop',
      period,
      name: 'oil',
    });
    expect(
      pageLineFact('maintLog', bag({ maintenance: rows, lens: { ...lens, service: 'oil' } })),
    ).toEqual({ id: 'maintLogCost', name: 'oil', dir: 'up' });
    expect(pageLineFact('maintLog', bag({ lens }))).toBeNull();
  });

  it('names the report share inside the selected period', () => {
    const period = 'آخر ٣ شهور';
    expect(
      pageLineFact(
        'reports',
        bag({ reportFuel: 70, reportMaint: 30, reportTotal: 100, lens: { period } }),
      ),
    ).toEqual({ id: 'reportsShare', period, kind: 'fuel', pct: 70 });
    expect(
      pageLineFact(
        'reports',
        bag({ reportFuel: 40, reportMaint: 60, reportTotal: 100, lens: { period } }),
      ),
    ).toEqual({ id: 'reportsShare', period, kind: 'maint', pct: 60 });
    expect(
      pageLineFact(
        'reports',
        bag({ reportFuel: 55, reportMaint: 45, reportTotal: 100, lens: { period } }),
      ),
    ).toEqual({ id: 'reportsEvenPeriod', period });
  });

  it('says whether chart-period consumption is above usual when no month spiked', () => {
    expect(
      pageLineFact(
        'charts',
        bag({
          chartsFrom: '2026-10-01',
          chartsTo: '2026-10-10',
          lens: { period: 'الشهر ده' },
          fills: [
            ...[0, 1, 2, 3, 4, 5].map((i) =>
              fill({
                id: `c${i}`,
                odometer: 1000 + i * 500,
                liters: i < 3 ? 40 : 50,
                cost: 50,
                date: i < 3 ? `2026-08-0${i + 1}` : `2026-10-0${i}`,
              }),
            ),
          ],
        }),
      ),
    ).toEqual({ id: 'chartsUse', dir: 'worse', period: 'الشهر ده' });
  });

  it('names the spend leader only when it clearly leads', () => {
    expect(
      pageLineFact('reports', bag({ reportFuel: 80, reportMaint: 20, reportTotal: 100 })),
    ).toEqual({ id: 'reportsFuel' });
    expect(
      pageLineFact('reports', bag({ reportFuel: 55, reportMaint: 45, reportTotal: 100 })),
    ).toEqual({ id: 'reportsEven' });
    expect(
      pageLineFact('reports', bag({ reportFuel: 40, reportMaint: 0, reportTotal: 40 })),
    ).toEqual({
      id: 'reportsFuel',
    });
  });
});

describe('page line facts match the rest of the app', () => {
  const service = (over: Partial<Maintenance>): Maintenance => ({
    id: 'm',
    carId: 'c1',
    type: 'oil',
    recordType: 'service',
    odometer: 1000,
    cost: 0,
    date: '2026-01-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  });

  it('stops nagging about an oil due that a newer oil change replaced', () => {
    const maintenance = [
      service({ id: 'old-oil', dueKm: 5000 }),
      service({ id: 'new-oil', date: '2026-03-01', odometer: 5100 }),
      service({ id: 'brakes', type: 'brakes', dueKm: 5300 }),
    ];
    const facts = pageLineFacts('maintenance', bag({ odometer: 5200, maintenance }));
    expect(facts.map((fact) => fact.id)).not.toContain('maintPair');
  });

  it('leaves papers out of the car health line', () => {
    expect(
      pageLineFact(
        'health',
        bag({
          upcoming: [
            { label: 'Brakes', status: 'dueSoon', paper: false },
            { label: 'License', status: 'dueSoon', paper: true },
          ],
        }),
      ),
    ).toEqual({ id: 'healthSoon', name: 'Brakes' });
  });
});

describe('a line that moves', () => {
  const day = { days: 1, about: false } as const;
  const full = bag({
    dues: [due({ id: 'oil', labelKey: 'maintenance.type.oil', status: 'dueSoon' })],
    maintenance: [maint({ id: '1', type: 'oil', date: '2026-01-01' })],
    today: '2026-12-31',
  });
  const near = { ...full, occasion: { id: 'newYear', name: 'New Year', ...day } } as typeof full;

  it('says the near occasion first on Home, on every opening', () => {
    for (let turn = 0; turn < 7; turn++) {
      expect(pageLineFact('home', near, turn)).toMatchObject({ id: 'occasionIn' });
      expect(pageLineFact('home', near, turn, 1)).not.toMatchObject({ id: 'occasionIn' });
    }
  });

  it('says something else each time a page is shown again', () => {
    for (const page of ['home', 'maintenance', 'vault', 'budget', 'more', 'fines'] as const) {
      const said = [0, 1].map((visit) => JSON.stringify(pageLineFact(page, near, 3, visit)));
      expect(new Set(said).size, page).toBe(2);
    }
  });

  it('brings the occasion to the other pages too, but not to a filtered one', () => {
    const all = (page: 'maintenance' | 'charts') =>
      [0, 1, 2, 3, 4, 5].map((visit) => pageLineFact(page, near, 0, visit)?.id);
    expect(all('maintenance')).toContain('occasionIn');
    expect(all('charts').slice(0, 1)).not.toContain('occasionIn');
  });

  it('leaves no page without a line while Home has one', () => {
    const pages = ['fuel', 'around', 'maintenance', 'upcoming', 'pretrip', 'vault', 'breakdowns', 'budget', 'passport', 'health', 'more', 'expenses', 'fines'] as const;
    for (const page of pages) expect(pageLineFact(page, full), page).not.toBeNull();
    // A car with no records has nothing to say, and nothing is made up.
    expect(pageLineFact('more', bag({}))).toBeNull();
  });
});
