import { describe, expect, it } from 'vitest';
import { ar } from '../i18n/ar';
import type { Breakdown, DueItem, FillUp, Maintenance } from './models';
import { pageLineFact, pageLineSentence, rewriteKeepsFacts, type PageLineBag } from './page-line';

function fill(
  partial: Partial<FillUp> & Pick<FillUp, 'id' | 'odometer' | 'liters' | 'cost' | 'tankFull'>,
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

const worseFills = [
  fill({ id: 'a', odometer: 10000, liters: 40, cost: 50, tankFull: true, date: '2026-01-01' }),
  fill({ id: 'b', odometer: 10500, liters: 40, cost: 50, tankFull: true, date: '2026-01-15' }),
  fill({ id: 'c', odometer: 11000, liters: 50, cost: 60, tankFull: true, date: '2026-01-29' }),
];

const flatFills = [
  worseFills[0]!,
  worseFills[1]!,
  fill({ id: 'ok', odometer: 11000, liters: 40, cost: 50, tankFull: true, date: '2026-01-29' }),
];

describe('pageLineFact', () => {
  it('hides home when the log has nothing to say', () => {
    expect(pageLineFact('home', bag())).toBeNull();
  });

  it('keeps a dashboard line when consumption is in the usual range', () => {
    expect(pageLineFact('home', bag({ fills: flatFills }))).toEqual({ id: 'homeFlat' });
  });

  it('combines higher consumption with the next due item', () => {
    const fact = pageLineFact(
      'home',
      bag({
        fills: worseFills,
        dues: [due({ id: 'oil', labelKey: 'maintenance.type.oil', status: 'dueSoon' })],
        labelDue: () => 'الزيت',
      }),
    );
    expect(fact).toEqual({ id: 'homeBoth', label: 'الزيت' });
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
    expect(
      pageLineFact(
        'maintenance',
        bag({
          maintenance: [
            maint({ id: '1', type: 'oil', dueKm: 10000 }),
            maint({ id: '2', type: 'brakes', dueKm: 20000 }),
          ],
        }),
      ),
    ).toBeNull();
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
    expect(pageLineFact('budget', bag({ budgetRemaining: 0, dues: oil }))).toBeNull();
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
              tankFull: true,
              date: '2026-07-02',
            }),
            fill({
              id: 'a',
              odometer: 2,
              liters: 10,
              cost: 50,
              tankFull: true,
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
        fill({ id: 'j', odometer: 1000, distanceKm: 100, liters: 10, cost: 100, tankFull: true, date: '2026-07-02' }),
        fill({ id: 'a', odometer: 1100, liters: 10, cost: 50, tankFull: true, date: '2026-08-02' }),
        fill({ id: 'o', odometer: 1200, liters: 10, cost: 40, tankFull: true, date: '2026-10-02' }),
      ],
      maintenance: [maint({ id: 'm', type: 'brakes', date: '2026-08-15', cost: 400 })],
    };
    expect(pageLineFact('charts', bag(data))).toEqual({ id: 'charts', month: '2026-08' });
    expect(
      pageLineFact('charts', bag({ ...data, chartsFrom: '2026-10-01', chartsTo: '2026-10-10' })),
    ).toEqual({ id: 'chartsUse', dir: 'flat', period: '' });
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
        tankFull: true,
        date: '2026-07-15',
        fuelGrade: 'gasoline92',
      }),
      fill({
        id: 'now',
        odometer: 2,
        liters: 10,
        cost: 300,
        tankFull: true,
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
              tankFull: true,
              date: '2026-09-01',
              fuelGrade: 'gasoline95',
            }),
            fill({
              id: 'a92',
              odometer: 2,
              liters: 40,
              cost: 560,
              tankFull: true,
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
            fill({
              id: 'old',
              odometer: 1,
              liters: 10,
              cost: 20,
              tankFull: true,
              date: '2026-08-02',
            }),
            fill({
              id: 'now',
              odometer: 2,
              liters: 50,
              cost: 80,
              tankFull: true,
              date: '2026-10-02',
            }),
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

describe('rewriteKeepsFacts', () => {
  it('allows the same number in Arabic digits and rejects a new one', () => {
    expect(rewriteKeepsFacts('آخر تعبئة من 12 يوم.', 'آخر تعبئة من ١٢ يوم.')).toBe(true);
    expect(rewriteKeepsFacts('آخر تعبئة من 12 يوم.', 'آخر تعبئة من 3 يوم.')).toBe(false);
  });

  it('rejects a rewrite that drops the original words', () => {
    expect(
      rewriteKeepsFacts('لو الزيت اتأجل، السقف يستحمل.', 'لو الزيت لم ينفع، الملك إ بط argitar.'),
    ).toBe(false);
    expect(
      rewriteKeepsFacts(
        'زيت المحرك وتيل الفرامل قربوا من بعض، اعملهم في زيارة واحدة.',
        'اجة الزيت وزيت المحرك عقبوها كدا لكن في زيارة واحدة.',
      ),
    ).toBe(false);
  });
});

describe('rewriteKeepsFacts: a trim the model can actually produce', () => {
  it('keeps a shorter sentence that reuses the same words and numbers', () => {
    const source = 'صرفت ٥٠٠ جنيه بنزين الأسبوع ده، أعلى من العادي.';
    expect(rewriteKeepsFacts(source, 'بنزين الأسبوع ده ٥٠٠ جنيه، أعلى من العادي.')).toBe(true);
    expect(rewriteKeepsFacts(source, 'صرفت ٥٠٠ جنيه بنزين الأسبوع ده، أعلى من العادي.')).toBe(true);
  });

  it('still rejects a shorter line that drops most of the sentence', () => {
    expect(rewriteKeepsFacts('صرفت ٥٠٠ جنيه بنزين الأسبوع ده، أعلى من العادي.', '٥٠٠ جنيه.')).toBe(
      false,
    );
  });
});
