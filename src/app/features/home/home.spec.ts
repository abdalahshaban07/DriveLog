import { describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePage } from './home';
import { By } from '@angular/platform-browser';
import { MonthOutlookCard } from './cards/month-outlook/month-outlook';
import { HomeCharts } from './home-charts';
import { Db } from '../../data/db';
import { I18n } from '../../i18n/i18n';
import { InstallPwa } from '../../pwa/install-pwa';
import { routes } from '../../app.routes';

const monthCard = (fixture: ComponentFixture<HomePage>): MonthOutlookCard =>
  fixture.debugElement.query(By.directive(MonthOutlookCard)).componentInstance;

describe('HomePage', () => {
  let maintenanceRows: { id: string; type: string; dueKm: number; date: string; odometer: number }[] = [];
  let fuelUseFills: {
    id: string;
    date: string;
    liters: number;
    cost: number;
    odometer: number;
    distanceKm: number;
    tankFull: boolean;
    createdAt: string;
    updatedAt: string;
  }[] = [];

  let licenseExpiry: string | undefined;

  beforeEach(async () => {
    fuelUseFills = [];
    licenseExpiry = undefined;
    maintenanceRows = [];
    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideRouter(routes),
        {
          provide: Db,
          useValue: {
            cars: () => [
              {
                id: 'c1',
                nickname: 'Car',
                plate: 'ABC 123',
                currentOdometer: 1000,
                initialOdometer: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            car: () => ({
              id: 'c1',
              licenseExpiry,
              nickname: 'Car',
              plate: 'ABC 123',
              currentOdometer: 1000,
              initialOdometer: 0,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            }),
            settings: () => ({
              language: 'en',
              theme: 'dark',
              look: 'receipt',
              currency: 'EGP',
              unitSystem: 'metric',
              installBannerDismissed: true,
              remindersEnabled: true,
            }),
            fillUps: () => fuelUseFills,
            maintenance: () => maintenanceRows,
            breakdowns: () => [],
            otherExpenses: () => [],
            expensePeriods: () => [],
            catalog: () => [],
            parts: () => [],
            partOverrides: () => [],
            healthNotificationState: () => [],
            vehicleDocuments: () => [],
            preTripChecks: () => [],
            chargeSessions: () => [],
            fuelPriceHistory: () => [],
            backupState: () => null,
            snapshotCurrency: () => 'EGP',
            updateSettings: async () => undefined,
          },
        },
        {
          provide: InstallPwa,
          useValue: {
            canPrompt: () => false,
            installed: () => false,
            promptInstall: async () => undefined,
          },
        },
        {
          provide: I18n,
          useValue: {
            t: (k: string) => k,
            formatNumber: (n: number) => String(n),
            formatUnit: (n: number) => String(n),
            formatDate: (d: string) => d,
            formatMoney: (n: number) => String(n),
            language: () => 'en' as const,
            dir: () => 'ltr' as const,
          },
        },
      ],
    }).compileComponents();
  });

  it('builds month outlook and stays quiet when nothing is due', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.attention()).toEqual([]);
    const month = monthCard(fixture);
    expect(month.monthOutlook().actual).toBe(0);
    expect(month.monthOutlook().previous).toBe(0);
    expect(month.monthOutlook().projected).toBeNull();
    expect(month.monthVsLast()).toBeNull();
    expect(month.fuelUse()).toBeNull();
    expect(fixture.nativeElement.querySelector('.month-outlook')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.fuel-use')).toBeFalsy();
    expect(month.monthPace(10, 31)).toBe(32);
    expect(month.monthPace(0, 0)).toBe(0);
    expect(page.headerLine()).toBe('Car · \u2066ABC 123\u2069 · 1000 common.km');
    expect(page.paperLines(page.db.car()!).map((paper) => paper.tone)).toEqual(['plain', 'plain']);
    const flagged = page.paperLines({
      ...page.db.car()!,
      licenseExpiry: '2000-01-01',
      registrationExpiry: '2099-01-01',
    });
    expect(flagged.map((paper) => paper.tone)).toEqual(['overdue', 'plain']);
  });

  it('renders dashboard list-reveal panel', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.home-panel--dashboard.list-reveal');
    expect(panel).toBeTruthy();
  });

  it('renders the pulse as economy only', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(fixture.nativeElement.querySelector('.pulse')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.pulse__hero')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.pulse__facts')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.pulse__spend')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.period-card')).toBeFalsy();
    expect(page.economyCaption()).toBeNull();
  });

  it('keeps an empty reports tab free of a spend hero', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.componentInstance.view.set('reports');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.report-hero')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.empty-state')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-period-range')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.reports-list')).toBeFalsy();
    expect(fixture.componentInstance.reportRangePreset()).toBe('3months');
  });

  it('keeps the charts tab shell outside the deferred grid', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.componentInstance.view.set('charts');
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.charts-panel');
    expect(panel.querySelector('.tab-glance')).toBeFalsy();
    expect(panel.querySelector('.ledger')).toBeFalsy();
    expect(panel.querySelector('.stack-legend')).toBeFalsy();
    expect(fixture.componentInstance.chartRangePreset()).toBe('3months');
    expect(panel.querySelector('.period-range__label')?.textContent?.trim()).toBe('history.range');
    expect(panel.querySelector('.history-range__btn--on')?.textContent?.trim()).toBe(
      'history.range3Months',
    );
    expect(panel.querySelectorAll('.history-range__btn').length).toBe(4);
    expect(panel.querySelector('.history-filter__dates')).toBeFalsy();
  });

  it('keeps the charts grid to the three main trends', () => {
    const fixture = TestBed.createComponent(HomeCharts);
    fixture.componentRef.setInput('window', { from: undefined, to: undefined });
    fixture.detectChanges();
    const labels = [...fixture.nativeElement.querySelectorAll('.chart-card__label')].map(
      (node: Element) => node.textContent?.trim(),
    );
    expect(labels).toEqual(['charts.periodSpend', 'reports.glance.economy', 'charts.kmDriven']);
    expect(fixture.componentInstance.priceMoved()).toBe(false);
  });

  it('filters chart spend with the same range windows as reports', () => {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const today = `${now.getFullYear()}-${month}-${day}`;
    const stamp = (date: string) => ({
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    fuelUseFills.push(
      {
        id: 'in',
        date: today,
        liters: 28.1,
        cost: 914,
        odometer: 1514,
        distanceKm: 514,
        tankFull: true,
        ...stamp(today),
      },
      {
        id: 'out',
        date: '2020-01-01',
        liters: 40,
        cost: 5000,
        odometer: 100,
        distanceKm: 400,
        tankFull: true,
        ...stamp('2020-01-01'),
      },
    );
    const fixture = TestBed.createComponent(HomePage);
    const page = fixture.componentInstance;
    page.view.set('charts');
    fixture.detectChanges();
    const charts = TestBed.createComponent(HomeCharts);
    charts.componentRef.setInput('window', page.chartWindow());
    charts.detectChanges();
    expect(charts.componentInstance.spendTotal()).toBe(914);
    const customBtn = [...fixture.nativeElement.querySelectorAll('.history-range__btn')].find(
      (node) => node.textContent?.trim() === 'history.rangeCustom',
    ) as HTMLButtonElement;
    customBtn.click();
    fixture.detectChanges();
    expect(page.chartRangePreset()).toBe('custom');
    page.chartFrom.set('2020-01-01');
    page.chartTo.set('2020-01-31');
    fixture.detectChanges();
    charts.componentRef.setInput('window', page.chartWindow());
    charts.detectChanges();
    expect(charts.componentInstance.spendTotal()).toBe(5000);
    expect(fixture.nativeElement.querySelector('.charts-panel .history-filter__dates')).toBeTruthy();
  });

  it('sums the reports sheet inside the selected range', () => {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const today = `${now.getFullYear()}-${month}-${day}`;
    const stamp = (date: string) => ({
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    fuelUseFills.push(
      {
        id: 'in',
        date: today,
        liters: 28.1,
        cost: 914,
        odometer: 1514,
        distanceKm: 514,
        tankFull: true,
        ...stamp(today),
      },
      {
        id: 'out',
        date: '2020-01-01',
        liters: 40,
        cost: 5000,
        odometer: 100,
        distanceKm: 400,
        tankFull: true,
        ...stamp('2020-01-01'),
      },
    );
    const fixture = TestBed.createComponent(HomePage);
    fixture.componentInstance.view.set('reports');
    fixture.detectChanges();
    const hero = fixture.nativeElement.querySelector('.report-hero')?.textContent ?? '';
    expect(hero).toContain('914');
    expect(hero).not.toContain('5000');
    expect(hero).toContain('reports.costKm');
    expect(fixture.nativeElement.querySelector('.report-mix')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.reports-list')).toBeFalsy();
    fixture.componentInstance.setReportRange('custom');
    fixture.componentInstance.reportFrom.set('2020-01-01');
    fixture.componentInstance.reportTo.set('2020-01-31');
    fixture.detectChanges();
    const custom = fixture.nativeElement.querySelector('.report-hero')?.textContent ?? '';
    expect(custom).toContain('5000');
    expect(custom).not.toContain('914');
    expect(fixture.nativeElement.querySelector('.reports-panel .history-filter__dates')).toBeTruthy();
  });

  it('hides the needs list when nothing is urgent', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.needs')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.vehicle-status')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.coming')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('app-page-header app-weather-tip')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.rec-section')).toBeFalsy();
  });

  it('explains a liter drop by the shorter distance', () => {
    const now = new Date();
    const day = Math.min(now.getDate(), 28);
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, day);
    const curr = new Date(now.getFullYear(), now.getMonth(), day);
    const stamp = (date: Date) => {
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const dom = String(date.getDate()).padStart(2, '0');
      return `${date.getFullYear()}-${month}-${dom}`;
    };
    const row = (id: string, date: string, liters: number, distanceKm: number, odometer: number) => ({
      id,
      date,
      liters,
      cost: liters,
      odometer,
      distanceKm,
      tankFull: true,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    fuelUseFills.push(row('f-prev', stamp(prev), 39, 510, 1510), row('f-now', stamp(curr), 24, 320, 1830));
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fuel-use')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.month-outlook .fuel-use__why')?.textContent).toBe(
      'home.useWhy.down.distance',
    );
    const facts = fixture.nativeElement.querySelector('.fuel-use__facts')?.textContent ?? '';
    expect(facts).toContain('home.useDistance');
    expect(facts).toContain('home.useLiters');
    expect(fixture.nativeElement.querySelector('.fuel-use__window')?.textContent).toBe(
      'home.useWindow',
    );
    expect(monthCard(fixture).fuelUse()?.currentEnd).toBe(stamp(now));
    const order = [...fixture.nativeElement.querySelectorAll(
      '.pulse, app-weather-tip, app-quick-log, .needs, .coming, .month-outlook, .vehicle-status',
    )].map((node: Element) => node.tagName === 'APP-WEATHER-TIP' || node.tagName === 'APP-QUICK-LOG'
      ? node.tagName.toLowerCase()
      : [...node.classList].find((name) => name !== 'list-reveal') ?? node.tagName);
    expect(order).toEqual(['app-weather-tip', 'pulse', 'app-quick-log', 'month-outlook']);
  });

  it('keeps quick log right under the main card, above what is due', () => {
    licenseExpiry = '2000-01-01';
    const date = '2026-01-01';
    fuelUseFills.push({
      id: 'f1',
      date,
      liters: 30,
      cost: 600,
      odometer: 1000,
      distanceKm: 300,
      tankFull: true,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const quick = fixture.nativeElement.querySelector('app-quick-log') as HTMLElement;
    expect(quick.previousElementSibling?.classList).toContain('pulse');
    expect(quick.nextElementSibling?.classList).toContain('needs');
  });

  it('shows liters and km when last month fueled after the same day', () => {
    const now = new Date();
    const prevEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const curr = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const stamp = (date: Date) => {
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const dom = String(date.getDate()).padStart(2, '0');
      return `${date.getFullYear()}-${month}-${dom}`;
    };
    const row = (id: string, date: string, liters: number, distanceKm: number, odometer: number) => ({
      id,
      date,
      liters,
      cost: liters * 20,
      odometer,
      distanceKm,
      tankFull: true,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    fuelUseFills.push(
      row('late', stamp(prevEnd), 40, 500, 1500),
      row('now', stamp(curr), 22, 280, 1780),
    );
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const facts = fixture.nativeElement.querySelector('.fuel-use__facts')?.textContent ?? '';
    expect(facts).toContain('home.useDistance');
    expect(facts).toContain('280');
    expect(facts).toContain('500');
    expect(facts).toContain('home.useLiters');
    expect(facts).toContain('22');
    expect(facts).toContain('40');
    const use = monthCard(fixture).fuelUse();
    expect(use?.previousLiters).toBe(40);
    expect(use?.liters).toBe(22);
    if (prevEnd.getDate() > now.getDate()) {
      expect(use?.reason).toBeNull();
      expect(fixture.nativeElement.querySelector('.fuel-use__why')).toBeFalsy();
    }
  });

  it('shows liters and km when consumption barely moved', () => {
    const now = new Date();
    const day = Math.min(now.getDate(), 28);
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, day);
    const curr = new Date(now.getFullYear(), now.getMonth(), day);
    const stamp = (date: Date) => {
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const dom = String(date.getDate()).padStart(2, '0');
      return `${date.getFullYear()}-${month}-${dom}`;
    };
    const row = (id: string, date: string, liters: number, distanceKm: number, odometer: number) => ({
      id,
      date,
      liters,
      cost: liters,
      odometer,
      distanceKm,
      tankFull: true,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    });
    fuelUseFills.push(row('flat-prev', stamp(prev), 30, 400, 1400), row('flat-now', stamp(curr), 30.2, 400, 1800));
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect(monthCard(fixture).fuelUseWhy()).toBeNull();
    const facts = fixture.nativeElement.querySelector('.fuel-use__facts')?.textContent ?? '';
    expect(facts).toContain('home.useDistance');
    expect(facts).toContain('home.useLiters');
    expect(facts).toContain('30');
    expect(facts).toContain('400');
  });

  it('keeps a future service off the paper list', () => {
    maintenanceRows.push({ id: 'm1', type: 'oil', dueKm: 5000, date: '2026-01-01', odometer: 1000 });
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.needs')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('.coming')).toBeFalsy();
  });
});
