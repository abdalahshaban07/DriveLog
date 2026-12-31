import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Openings } from '../../core/openings';
import { isNative } from '../../core/platform';
import { Db } from '../../data/db';
import {
  coarseCoords,
  currentWeather,
  getCoords,
  locationPermission,
  type WeatherNow,
} from '../../data/remote';
import { todayDateOnly } from '../../domain/dues';
import { nextExpiringDoc, vaultExpiryForKind } from '../../domain/vehicle-docs';
import { daysUntil, inActivePeriod, periodTotals } from '../../domain/expense-period';
import { fuelBoard, fuelDashboardMetrics, sparklineGeometry } from '../../domain/fuel-dashboard';
import { tankEconomyVsAvg, TANK_ECONOMY_FLAT_PCT } from '../../domain/economy';
import { type DateWindow } from '../../domain/insights';
import type { Car, ExpenseCategory, ExpensePeriod } from '../../domain/models';
import { buildUpcoming, upcomingKmLabel, upcomingMeta, upcomingStatusLabel, upcomingTitle, type UpcomingItem } from '../../domain/upcoming';
import { reminderLimits } from '../../domain/reminder-limits';
import { SAMPLE_CAR_ID } from '../../domain/sample-data';
import {
  buildSetupChecklist,
  isRealFillUp,
  shouldShowSetupChecklist,
} from '../../domain/setup-checklist';
import { buildReportBrief, recurringBreakdownCount } from '../../domain/smart-reports';
import { rangeBoundsForPreset, type HistoryRangePreset } from '../../domain/export-history';
import { lastPeriod } from '../../domain/occasions';
import { pageLinePeriod, type PageLineId } from '../../domain/page-line';
import { homeHealthSummary } from '../../domain/vehicle-facts';
import { I18n } from '../../i18n/i18n';
import { DueRow } from '../../ui/due-row';
import { HealthRow } from '../../ui/health-row/health-row';
import type { MsgKey } from '../../i18n/en';
import { AutoBackup } from '../../pwa/auto-backup';
import { InstallPwa } from '../../pwa/install-pwa';
import { PageHeader } from '../../ui/page-header';
import { groupKeys } from '../../ui/group-keys';
import { PageLine } from '../../ui/page-line/page-line';
import { PeriodRange } from '../../ui/period-range';
import { InstallCard } from './cards/install-card/install-card';
import { FuelRangeCard } from './cards/fuel-range/fuel-range';
import { MonthOutlookCard } from './cards/month-outlook/month-outlook';
import { PriceWatchCard } from './cards/price-watch/price-watch';
import { QuickLog } from './cards/quick-log/quick-log';
import { WeatherTipCard } from './cards/weather-tip/weather-tip';
import { SampleBanner } from './cards/sample-banner/sample-banner';
import { SetupChecklist, type ChecklistItem } from './cards/setup-checklist/setup-checklist';
import { SeasonCard } from './cards/season-card/season-card';
import { YearCard } from './cards/year-card/year-card';
import { HomeCharts } from './home-charts';

type HomeView = 'dashboard' | 'reports' | 'charts';
type AttentionTone = 'soon' | 'overdue';
type PaperTone = 'plain' | AttentionTone;

interface AttentionRow {
  id: string;
  title: string;
  detail: string;
  tone: AttentionTone;
  route: string;
}

interface PaperLine {
  id: 'license' | 'registration';
  name: string;
  value: string;
  tone: PaperTone;
}

/** The weather outlives the page: coming back to Home asks for nothing for a while. */
const WEATHER_FRESH_MS = 20 * 60 * 1000;
let recentWeather: { at: number; now: WeatherNow } | null = null;

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeader,
    RouterLink,
    HomeCharts,
    PeriodRange,
    SampleBanner,
    SetupChecklist,
    InstallCard,
    FuelRangeCard,
    PriceWatchCard,
    MonthOutlookCard,
    SeasonCard,
    YearCard,
    QuickLog,
    HealthRow,
    DueRow,
    WeatherTipCard,
    PageLine,
  ],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class HomePage {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  private readonly route = inject(ActivatedRoute);
  private readonly openings = inject(Openings);
  private readonly router = inject(Router);
  private readonly install = inject(InstallPwa);
  private readonly autoBackup = inject(AutoBackup);
  private readonly glanceStrip = viewChild<ElementRef<HTMLElement>>('glanceStrip');

  readonly view = signal<HomeView>('dashboard');
  readonly linePage = computed((): PageLineId => {
    const view = this.view();
    switch (view) {
      case 'dashboard':
        return 'home';
      case 'reports':
        return 'reports';
      case 'charts':
        return 'charts';
      default: {
        const _never: never = view;
        return _never;
      }
    }
  });
  readonly chartRangePreset = signal<HistoryRangePreset>('3months');
  readonly chartFrom = signal('');
  readonly chartTo = signal('');
  readonly reportRangePreset = signal<HistoryRangePreset>('3months');
  readonly reportFrom = signal('');
  readonly reportTo = signal('');
  readonly glanceFlash = signal(false);
  readonly weather = signal<WeatherNow | null>(null);
  readonly weatherBusy = signal(false);

  onGroupKey(event: KeyboardEvent): void {
    groupKeys(event);
  }

  readonly tabOptions: { id: HomeView; labelKey: MsgKey }[] = [
    { id: 'dashboard', labelKey: 'home.tab.dashboard' },
    { id: 'reports', labelKey: 'home.tab.reports' },
    { id: 'charts', labelKey: 'home.tab.charts' },
  ];

  readonly activeCarId = computed(() => this.db.car()?.id ?? '');
  readonly reportWindow = computed((): ExpensePeriod => {
    const carId = this.activeCarId();
    const preset = this.reportRangePreset();
    if (preset === 'custom') {
      const from = this.reportFrom();
      const to = this.reportTo();
      return {
        id: 'reports-view',
        carId,
        startDate: from || '0001-01-01',
        endDate: to || undefined,
      };
    }
    const bounds = rangeBoundsForPreset(preset, todayDateOnly());
    return {
      id: 'reports-view',
      carId,
      startDate: bounds.from,
      endDate: bounds.to,
    };
  });
  private readonly reportOccasion = computed(() => {
    const preset = this.reportRangePreset();
    return preset === 'ramadan' || preset === 'feast' ? lastPeriod(preset, todayDateOnly()) : null;
  });
  readonly totals = computed(() =>
    periodTotals(
      this.reportWindow(),
      this.db.fillUps(),
      this.db.maintenance(),
      this.db.breakdowns(),
      this.db.otherExpenses(),
    ),
  );
  readonly reportBrief = computed(() =>
    buildReportBrief({
      fills: this.db.fillUps(),
      maintenance: this.db.maintenance(),
      period: this.reportWindow(),
      totals: this.totals(),
    }),
  );
  readonly reportCostPerKm = computed(() => {
    const km = this.reportBrief().distanceKm;
    const fuel = this.totals().fuel;
    if (km <= 0 || fuel <= 0) {
      return null;
    }
    return fuel / km;
  });
  readonly reportRepeats = computed(() =>
    recurringBreakdownCount(
      this.db.breakdowns().filter((row) => inActivePeriod(row.date, this.reportWindow())),
    ),
  );
  readonly economyVsUsual = computed(() => tankEconomyVsAvg(this.db.fillUps()));
  readonly fuelMetrics = computed(() => fuelDashboardMetrics(this.db.fillUps()));
  readonly fuelPulse = computed(() => fuelBoard(this.db.fillUps()));
  readonly per100Unit = computed(() =>
    this.fuelMetrics().gas ? ('common.m3Per100' as const) : ('common.lPer100' as const),
  );
  readonly kmPerUnit = computed(() =>
    this.fuelMetrics().gas ? ('common.kmPerM3' as const) : ('common.kmPerL' as const),
  );
  readonly pulseSpark = computed(() =>
    sparklineGeometry(this.fuelPulse().series, 360, 84, this.fuelPulse().overallL100),
  );
  /** Instrument-cluster facts under the hero: cost/km plus this month's distance and liters. */
  readonly pulseFacts = computed(
    (): { id: string; label: string; value: string; unit?: string; hint?: string }[] => {
      const board = this.fuelPulse();
      const month = this.i18n.t('home.monthSpend');
      const facts: { id: string; label: string; value: string; unit?: string; hint?: string }[] = [];
      if (board.costPerKm != null && board.costPerKm > 0) {
        facts.push({
          id: 'cost',
          label: this.i18n.t('home.costPerKm'),
          value: this.formatCostPerKm(board.costPerKm),
        });
      }
      if (board.monthKm > 0) {
        facts.push({
          id: 'km',
          label: this.i18n.t('home.useDistance'),
          value: this.i18n.formatNumber(Math.round(board.monthKm), { maximumFractionDigits: 0 }),
          unit: this.i18n.t('common.km'),
          hint: month,
        });
      }
      if (board.monthLiters > 0) {
        facts.push({
          id: 'liters',
          label: this.i18n.t('home.useLiters'),
          value: this.i18n.formatNumber(board.monthLiters, { maximumFractionDigits: 1 }),
          unit: this.i18n.t('common.liters'),
          hint: month,
        });
      }
      if (board.monthGas > 0) {
        facts.push({
          id: 'gas',
          label: this.i18n.t('fuel.gasVolume'),
          value: this.i18n.formatNumber(board.monthGas, { maximumFractionDigits: 1 }),
          unit: this.i18n.t('common.m3'),
          hint: month,
        });
      }
      return facts;
    },
  );
  readonly sampleMode = computed(() => this.db.settings().sampleMode === true);
  readonly hasRealFills = computed(() => this.db.fillUps().some(isRealFillUp));
  /** Empty only when the car has no logs at all. The range filter still hides rows. */
  readonly reportsHasSignal = computed(
    () =>
      this.totals().total > 0 ||
      this.fuelMetrics().recentL100 != null ||
      this.db.maintenance().length > 0 ||
      this.db.breakdowns().length > 0 ||
      this.db.otherExpenses().length > 0 ||
      this.hasRealFills(),
  );
  readonly showQuickLog = computed(
    () => !!this.db.car() && !this.sampleMode() && this.hasRealFills(),
  );
  readonly showInstallCard = computed(
    () =>
      this.hasRealFills() &&
      !this.sampleMode() &&
      !this.db.settings().installCardDismissed &&
      this.install.mode() !== null,
  );
  readonly checklistItems = computed((): ChecklistItem[] => {
    const draft = buildSetupChecklist({
      car: this.db.car(),
      fills: this.db.fillUps(),
      maintenance: this.db.maintenance(),
    });
    const routes: Record<(typeof draft)[number]['id'], { labelKey: MsgKey; route: string }> = {
      car: { labelKey: 'home.checklist.car', route: '/settings/car' },
      fill: { labelKey: 'home.checklist.fillUp', route: '/fill-up' },
      due: { labelKey: 'home.checklist.due', route: '/maintenance' },
    };
    return draft.map((d) => ({
      id: d.id,
      done: d.done,
      labelKey: routes[d.id].labelKey,
      route: routes[d.id].route,
    }));
  });
  readonly showChecklist = computed(() =>
    shouldShowSetupChecklist({
      sampleMode: this.sampleMode(),
      checklistDismissed: this.db.settings().checklistDismissed === true,
      items: this.checklistItems().map((i) => ({
        id: i.id as 'car' | 'fill' | 'due',
        done: i.done,
      })),
    }),
  );
  readonly headerLine = computed(() => {
    const car = this.db.car();
    if (!car) {
      return this.i18n.t('app.subtitle');
    }
    const spec = this.vehicleLine(car);
    const plate = car.plate?.trim();
    const km = `${this.i18n.formatNumber(car.currentOdometer, { maximumFractionDigits: 0 })} ${this.i18n.t('common.km')}`;
    const name = [car.nickname, spec, plate ? plateRun(plate) : '']
      .filter((part) => !!part)
      .join(' · ');
    return `${name} · ${km}`;
  });
  readonly nextVaultDoc = computed(() =>
    nextExpiringDoc(this.db.vehicleDocuments().filter((doc) => !doc.yearly)),
  );
  /** Linked backup folder with a stale weekly copy. */
  readonly backupOverdue = this.autoBackup.overdue;
  readonly backupLinked = this.autoBackup.connected;
  readonly backupBusy = signal(false);

  /**
   * Browsers drop folder write access when the app closes, so the weekly copy
   * needs one tap: re-grant inside the tap, then write. Settings stays the fallback.
   */
  async backUpFromBanner(): Promise<void> {
    if (this.backupBusy()) {
      return;
    }
    this.backupBusy.set(true);
    try {
      const ok = await this.autoBackup.grantAndBackUp();
      if (!ok) {
        await this.router.navigateByUrl('/settings/data');
      }
    } finally {
      this.backupBusy.set(false);
    }
  }
  /** At most one dismissible nudge on the dashboard, highest priority first. */
  readonly nudge = computed((): 'checklist' | 'vault' | 'install' | null => {
    if (this.showChecklist()) return 'checklist';
    const nextDoc = this.nextVaultDoc();
    const alreadyListed =
      nextDoc != null && this.attention().some((row) => row.id === nextDoc.kind);
    if (nextDoc && !alreadyListed) return 'vault';
    if (this.showInstallCard()) return 'install';
    return null;
  });
  readonly chartWindow = computed((): DateWindow =>
    historyWindow(this.chartRangePreset(), this.chartFrom(), this.chartTo()),
  );
  readonly chartsLineFrom = computed((): string | null =>
    this.linePage() === 'charts' ? (this.chartWindow().from ?? '') : null,
  );
  readonly chartsLineTo = computed((): string | null =>
    this.linePage() === 'charts' ? (this.chartWindow().to ?? '') : null,
  );
  readonly linePeriod = computed(() => {
    const page = this.linePage();
    if (page === 'reports') {
      return pageLinePeriod(
        this.reportRangePreset(),
        this.reportFrom(),
        this.reportTo(),
        (key, params) => this.i18n.t(key, params),
      );
    }
    if (page === 'charts') {
      return pageLinePeriod(
        this.chartRangePreset(),
        this.chartFrom(),
        this.chartTo(),
        (key, params) => this.i18n.t(key, params),
      );
    }
    return '';
  });
  readonly upcoming = computed(() => {
    const car = this.db.car();
    if (!car) {
      return [];
    }
    return buildUpcoming({
      maintenance: this.db.maintenance(),
      documents: this.db.vehicleDocuments(),
      odometer: car.currentOdometer,
      licenseExpiry: car.licenseExpiry,
      registrationExpiry: car.registrationExpiry,
      limits: reminderLimits(this.db.settings()),
    });
  });
  /** Home shows the next three; the full list lives on /upcoming. */
  readonly upcomingTop = computed(() => this.upcoming().slice(0, 3));
  readonly upcomingMore = computed(() => this.upcoming().length > 3);
  readonly healthSummary = computed(() => homeHealthSummary(this.db));
  readonly healthAttention = computed(() => this.healthSummary().attention);
  readonly healthTop = computed(() => this.healthSummary().top);
  /** Dated papers only. Part health stays in the vehicle-status block. */
  readonly attention = computed((): AttentionRow[] => {
    const car = this.db.car();
    if (!car) {
      return [];
    }
    return this.paperLines(car)
      .filter((paper): paper is PaperLine & { tone: AttentionTone } => paper.tone !== 'plain')
      .sort((a, b) => this.paperRank(a.tone) - this.paperRank(b.tone))
      .map((paper) => ({
        id: paper.id,
        title: paper.name,
        detail: paper.value,
        tone: paper.tone,
        route: '/vault',
      }));
  });

  comingTitle(item: UpcomingItem): string {
    return upcomingTitle(item, this.db.maintenance(), this.db.catalog(), this.comingTranslate);
  }

  comingMeta(item: UpcomingItem): string {
    return upcomingMeta(item, (day) => this.i18n.formatDate(day));
  }

  comingStatus(item: UpcomingItem): string {
    return upcomingStatusLabel(item, this.db.car()?.currentOdometer ?? 0, this.comingTranslate);
  }

  comingKmSub(item: UpcomingItem): string {
    return item.dueDate && item.dueKm != null
      ? upcomingKmLabel(item, this.db.car()?.currentOdometer ?? 0, this.comingTranslate)
      : '';
  }

  comingKind(item: UpcomingItem): 'service' | 'paper' {
    return item.maintenanceId ? 'service' : 'paper';
  }

  comingQuery(item: UpcomingItem): Record<string, string> | null {
    return item.maintenanceId ? { serviceFor: item.maintenanceId } : null;
  }

  private readonly comingTranslate = (key: string, params?: Record<string, number>): string =>
    this.i18n.t(key as MsgKey, params);

  constructor() {
    this.route.queryParamMap.subscribe((params) => {
      const v = params.get('view');
      if (v === 'reports' || v === 'charts' || v === 'dashboard') {
        this.view.set(v);
      }
    });
    // Again when the app comes back: Home may have been left on the screen since the morning.
    effect(() => {
      this.openings.count();
      untracked(() => void this.loadWeather());
    });
  }

  private async loadWeather(): Promise<void> {
    if (recentWeather && Date.now() - recentWeather.at < WEATHER_FRESH_MS) {
      this.weather.set(recentWeather.now);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    this.weatherBusy.set(!this.weather());
    try {
      // GPS often stays blank (denied, or the prompt never finishes). City weather does not need it.
      let coords = await coarseCoords();
      // Weather alone is no reason for Android's location question on the first screen.
      if (!coords && (!isNative() || (await locationPermission()) === 'granted')) {
        coords = await getCoords();
      }
      if (!coords) {
        return;
      }
      const now = await currentWeather(coords.lat, coords.lon);
      if (now) this.weather.set(now);
      recentWeather = now && { at: Date.now(), now };
    } finally {
      this.weatherBusy.set(false);
    }
  }

  async clearSample(): Promise<void> {
    await this.db.clearSampleData(SAMPLE_CAR_ID);
    await this.router.navigateByUrl('/setup');
  }

  async dismissChecklist(): Promise<void> {
    await this.db.updateSettings({ checklistDismissed: true });
  }

  async dismissInstallCard(): Promise<void> {
    await this.db.updateSettings({ installCardDismissed: true });
  }

  readonly installMode = this.install.mode;

  async promptInstall(): Promise<void> {
    await this.install.promptInstall();
    // Accepted or not, do not ask again from the home card.
    await this.db.updateSettings({ installCardDismissed: true });
  }

  onQuickSaved(): void {
    this.glanceFlash.set(true);
    this.glanceStrip()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => this.glanceFlash.set(false), 600);
  }

  vehicleLine(car: Car): string {
    return [car.year, car.make, car.model]
      .map((part) => part?.trim())
      .filter((part): part is string => !!part)
      .join(' · ');
  }

  economyTone(): 'none' | 'flat' | 'better' | 'worse' {
    const pct = this.fuelPulse().economyDeltaPct;
    if (pct == null) {
      return 'none';
    }
    if (Math.abs(pct) < TANK_ECONOMY_FLAT_PCT) {
      return 'flat';
    }
    return pct > 0 ? 'worse' : 'better';
  }

  economyCaption(): string | null {
    const tone = this.economyTone();
    switch (tone) {
      case 'none':
        return null;
      case 'flat':
        return this.i18n.t('fuel.vsUsualFlat');
      case 'worse':
      case 'better': {
        const abs = this.i18n.formatNumber(Math.abs(this.fuelPulse().economyDeltaPct ?? 0), {
          maximumFractionDigits: 0,
        });
        return tone === 'worse'
          ? this.i18n.t('fuel.vsUsualWorse', { pct: abs })
          : this.i18n.t('fuel.vsUsualBetter', { pct: abs });
      }
      default: {
        const _exhaustive: never = tone;
        return _exhaustive;
      }
    }
  }

  paperLines(car: Car): PaperLine[] {
    const kinds = [
      { id: 'license' as const, key: 'due.license' as const },
      { id: 'registration' as const, key: 'due.registration' as const },
    ];
    return kinds.map((kind) => {
      const days = this.licenseDays(this.paperExpiry(car, kind.id));
      const status = this.licenseStatus(days);
      const tone: PaperTone = status === 'soon' || status === 'overdue' ? status : 'plain';
      return {
        id: kind.id,
        name: this.i18n.t(kind.key),
        value: this.paperValue(days),
        tone,
      };
    });
  }

  private paperExpiry(car: Car, kind: 'license' | 'registration'): string | undefined {
    const onCar = kind === 'license' ? car.licenseExpiry : car.registrationExpiry;
    if (car.id !== this.activeCarId()) {
      return onCar;
    }
    return vaultExpiryForKind(this.db.vehicleDocuments(), kind) ?? onCar;
  }

  private paperValue(days: number | null): string {
    if (days == null) {
      return this.i18n.t('home.license.missing');
    }
    const n = this.i18n.formatNumber(Math.abs(days), { maximumFractionDigits: 0 });
    return days < 0
      ? this.i18n.t('vault.daysOver', { days: n })
      : this.i18n.t('home.license.days', { days: n });
  }

  private paperRank(tone: AttentionTone): number {
    return tone === 'overdue' ? 0 : 1;
  }

  licenseDays(expiry?: string): number | null {
    if (!expiry) {
      return null;
    }
    return daysUntil(expiry, todayDateOnly());
  }

  licenseStatus(days: number | null): 'missing' | 'overdue' | 'soon' | 'ok' {
    if (days == null) {
      return 'missing';
    }
    if (days < 0) {
      return 'overdue';
    }
    if (days <= 30) {
      return 'soon';
    }
    return 'ok';
  }

  formatMoney(value: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, 0);
  }

  formatCostPerKm(value: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, 2);
  }

  categoryLabel(cat: ExpenseCategory): string {
    return this.i18n.t(`charts.cat.${cat}` as MsgKey);
  }

  mixSeg(key: ExpenseCategory): 'fuel' | 'maint' | 'break' | 'other' {
    switch (key) {
      case 'fuel':
        return 'fuel';
      case 'maintenance':
        return 'maint';
      case 'breakdown':
        return 'break';
      case 'other':
        return 'other';
      default: {
        const _exhaustive: never = key;
        return _exhaustive;
      }
    }
  }

  mixPct(pct: number): string {
    return this.i18n.t('reports.pct', {
      pct: this.i18n.formatNumber(pct, { maximumFractionDigits: 0 }),
    });
  }

  reportSince(): string {
    const preset = this.reportRangePreset();
    if (preset === 'custom') {
      const from = this.reportFrom();
      const to = this.reportTo();
      if (from) {
        return this.i18n.t('home.period.since', { date: from });
      }
      if (to) {
        return this.i18n.t('reports.rangeUntil', { date: to });
      }
      return this.i18n.t('charts.periodAll');
    }
    const pair = this.reportOccasion();
    if (pair) {
      const day = (date: string) =>
        this.i18n.formatDate(date, { day: 'numeric', month: 'long', year: 'numeric' });
      return this.i18n.t('reports.occasion', {
        name: this.i18n.t(`occasion.${pair.last.id}`),
        from: day(pair.from),
        to: day(pair.to),
      });
    }
    return this.i18n.t('home.period.since', { date: this.reportWindow().startDate });
  }

  /** The same occasion a year before, once it was paid for too. */
  reportBefore(): string | null {
    const pair = this.reportOccasion();
    if (!pair?.before) {
      return null;
    }
    const { total } = periodTotals(
      {
        id: 'reports-before',
        carId: this.activeCarId(),
        startDate: pair.before.from,
        endDate: pair.before.to,
      },
      this.db.fillUps(),
      this.db.maintenance(),
      this.db.breakdowns(),
      this.db.otherExpenses(),
    );
    return total > 0
      ? this.i18n.t(
          pair.to < pair.last.to ? 'reports.occasionSameDays' : 'reports.occasionBefore',
          { name: this.i18n.t(`occasion.${pair.last.id}`), total: this.formatMoney(total) },
        )
      : null;
  }

  reportEconomyLine(): string | null {
    const vs = this.economyVsUsual();
    if (!vs) {
      return null;
    }
    const pct = this.i18n.formatNumber(Math.round(Math.abs(vs.deltaPct)), {
      maximumFractionDigits: 0,
    });
    switch (vs.direction) {
      case 'better':
        return this.i18n.t('reports.economyLine.better', { pct });
      case 'worse':
        return this.i18n.t('reports.economyLine.worse', { pct });
      case 'flat':
        return this.i18n.t('reports.economyLine.flat');
      default: {
        const _exhaustive: never = vs.direction;
        return _exhaustive;
      }
    }
  }

  setReportRange(id: HistoryRangePreset): void {
    this.reportRangePreset.set(id);
  }

  setChartRange(id: HistoryRangePreset): void {
    this.chartRangePreset.set(id);
  }

  setView(next: HomeView): void {
    this.view.set(next);
    void this.router.navigate([], {
      queryParams: { view: next === 'dashboard' ? null : next },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

function historyWindow(preset: HistoryRangePreset, from: string, to: string): DateWindow {
  if (preset === 'custom') {
    return { from: from || undefined, to: to || undefined };
  }
  const bounds = rangeBoundsForPreset(preset, todayDateOnly());
  return { from: bounds.from, to: bounds.to };
}

/** Keep a mixed Arabic/Latin plate in the order it was typed. */
function plateRun(plate: string): string {
  const rtl = /[\u0590-\u08FF]/.test(plate);
  return `${rtl ? '\u2067' : '\u2066'}${plate}\u2069`;
        }
