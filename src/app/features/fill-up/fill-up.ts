import { FormDrafts, bindFormDraft } from '../../data/form-draft';
import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Db } from '../../data/db';
import { FillAmount, litersForAmount } from '../../domain/fill-amount';
import {
  computeFillUpCost,
  lastFillUnitPriceFromHistory,
  lastFillWasGas,
  lastFuelGrade,
  needsManualUnitPrice,
  priceForGrade,
  resolveUnitPrice,
} from '../../domain/fill-up-cost';
import { isGas } from '../../domain/fuel-kind';
import { countryFromCurrency } from '../../domain/country';
import { todayDateOnly } from '../../domain/dues';
import { computeEconomySegments, recentEconomy } from '../../domain/economy';
import {
  baseOdometerForDistance,
  computeOdometerFromDistance,
  previousFillForCar,
  validateFillDistance,
} from '../../domain/fill-up-distance';
import type { FuelGrade } from '../../domain/models';
import { kWhPer100Km } from '../../domain/charge-economy';
import { distinctPlaceLabels } from '../../domain/place-labels';
import { isRealFillUp } from '../../domain/setup-checklist';
import { I18n } from '../../i18n/i18n';
import type { MsgKey } from '../../i18n/en';
import {
  countryFuelPrices,
  getCoords,
  locationPermission,
  nearbyPoi,
  type NearbyPoi,
} from '../../data/remote';
import { type ReceiptPick } from '../../domain/receipt-ocr';
import { ConfirmBar } from '../../ui/confirm-bar';
import { groupKeys } from '../../ui/group-keys';
import { DateField } from '../../ui/date-field';
import { buildGradeOptions, FuelGradeSelector } from '../../ui/fuel-grade-selector';
import { NumericField } from '../../ui/numeric-field';
import { PageHeader } from '../../ui/page-header';
import { PrimaryButton } from '../../ui/primary-button';
import { ReceiptPreview } from '../../ui/receipt-preview';
import { TextField } from '../../ui/text-field';
import { FillUpOcrCards } from './fill-up-ocr-cards';
import { FillUpScan } from './fill-up-scan';
import { FillUpScanState } from './fill-up-scan-state';
import { OdometerScan } from './odometer-scan';
import { OdometerReview } from './odometer-review';
import { OdometerScanState } from './odometer-scan-state';
import { VoiceLog } from '../voice/voice-log';
import { VoiceLogState } from '../voice/voice-log-state';
import { PriceWatch } from '../../pwa/price-watch';

const GRADE_KEYS: Record<FuelGrade, MsgKey> = {
  gasoline92: 'home.fuel92',
  gasoline95: 'home.fuel95',
  diesel: 'home.fuelDiesel',
  solar: 'home.fuelSolar',
  cng: 'fillUp.grade.cng',
  custom: 'fillUp.lastPaid',
};

type LogMode = 'fuel' | 'gas' | 'charge';
const LOG_MODES: readonly { id: LogMode; label: MsgKey }[] = [
  { id: 'fuel', label: 'fillUp.mode.fuel' },
  { id: 'gas', label: 'fillUp.mode.gas' },
  { id: 'charge', label: 'fillUp.mode.charge' },
];

@Component({
  selector: 'app-fill-up',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeader,
    NumericField,
    FuelGradeSelector,
    ReceiptPreview,
    DateField,
    TextField,
    PrimaryButton,
    ConfirmBar,
    RouterLink,
    FillUpScan,
    FillUpOcrCards,
    OdometerScan,
    OdometerReview,
    VoiceLog,
  ],
  providers: [FillUpScanState, OdometerScanState, VoiceLogState],
  templateUrl: './fill-up.html',
  styleUrl: './fill-up.scss',
})
export class FillUpPage {
  readonly drafts = inject(FormDrafts);
  draft: ReturnType<typeof bindFormDraft> | null = null;
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly router = inject(Router);
  readonly scan = inject(FillUpScanState);
  readonly odoScan = inject(OdometerScanState);
  readonly voice = inject(VoiceLogState);
  private readonly priceWatch = inject(PriceWatch);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);

  readonly distanceKm = signal('');
  /** Liters and money: type either one, the other follows. */
  readonly fill = new FillAmount(() => this.unitPrice());
  readonly liters = this.fill.liters;
  /** The petrol or solar picked. Natural gas has a log mode of its own, see grade(). */
  readonly fuelGrade = signal<FuelGrade | null>(null);
  readonly date = signal(todayDateOnly());
  readonly placeLabel = signal('');
  readonly note = signal('');
  readonly dateError = signal('');
  readonly distanceError = signal('');
  readonly distanceWarn = signal('');
  readonly litersError = signal('');
  readonly saving = signal(false);
  readonly editId = signal<string | null>(null);
  readonly confirmDelete = signal(false);
  readonly confirmDistanceHigh = signal(false);
  private distanceHighAcked = false;
  readonly locationBusy = signal(false);
  readonly locationError = signal('');
  readonly nearbyStations = signal<NearbyPoi[]>([]);
  readonly selectedStationId = signal<number | null>(null);
  readonly pricesBusy = signal(false);
  readonly pricesReady = signal(false);
  readonly legacyDistanceEdit = signal(false);
  readonly distanceTouched = signal(false);
  readonly fuelPrices = signal<Awaited<ReturnType<typeof countryFuelPrices>>>(null);
  readonly manualUnitPrice = signal('');
  /** What a liter really cost, from the receipt, the spoken amount or the saved record. Beats the board. */
  readonly paidUnitPrice = signal('');
  /** Price of a cubic meter. No board publishes it, so it is typed once and remembered. */
  readonly gasPrice = signal('');
  readonly nextDueBanner = signal(false);
  readonly modes = LOG_MODES;
  readonly logMode = signal<LogMode>('fuel');
  readonly gas = computed(() => this.logMode() === 'gas');
  readonly grade = computed((): FuelGrade | null => (this.gas() ? 'cng' : this.fuelGrade()));
  readonly chargeOdo = signal('');
  readonly chargeKWh = signal('');
  readonly chargeCost = signal('');
  readonly chargeDistance = signal('');
  readonly chargeOdoError = signal('');
  readonly chargeKWhError = signal('');
  readonly chargeCostError = signal('');
  readonly editChargeId = signal<string | null>(null);
  readonly softStation = signal<NearbyPoi | null>(null);
  readonly softStationDismissed = signal(false);

  readonly lastUnit = computed(() => lastFillUnitPriceFromHistory(this.db.fillUps(), this.gas()));

  /** Last logged fill, so the odometer strip can show date, volume, cost, and economy. */
  readonly lastFillGlance = computed(() => {
    const car = this.db.car();
    if (!car) {
      return null;
    }
    const fills = this.db.fillUps().filter((f) => f.id !== this.editId());
    const last = previousFillForCar(fills, car.id);
    if (!last) {
      return null;
    }
    const gas = isGas(last);
    const eco = recentEconomy(
      computeEconomySegments(fills.filter((f) => !f.carId || f.carId === car.id), gas),
    );
    const currency = last.currency ?? this.db.settings().currency;
    return {
      date: this.i18n.formatDate(last.date, { day: 'numeric', month: 'short' }),
      liters: this.i18n.formatUnit(last.liters, gas ? 'common.m3' : 'common.liters', 1),
      cost: this.i18n.formatMoney(last.cost, currency),
      economy: eco ? this.i18n.formatUnit(eco.l100, gas ? 'common.m3Per100' : 'common.lPer100', 1) : null,
      place: last.placeLabel?.trim() || null,
    };
  });

  readonly stationSuggestions = computed(() => distinctPlaceLabels(this.db.fillUps()));

  readonly fuelNearby = computed(() =>
    this.nearbyStations()
      .filter((p) => p.kind === 'fuel')
      .slice(0, 5),
  );

  readonly isFirstFill = computed(
    () =>
      !this.db
        .fillUps()
        .some((f) => f.id !== this.editId() && (!f.carId || f.carId === this.db.car()?.id)),
  );

  readonly distanceLabel = computed(() =>
    this.isFirstFill()
      ? this.i18n.t('fillUp.distanceSinceSetup')
      : this.i18n.t('fillUp.distanceKm'),
  );

  readonly showTankHint = computed(() => this.db.car()?.tankCapacityLiters == null);

  readonly gradeOptions = computed(() => buildGradeOptions(this.fuelPrices(), GRADE_KEYS));

  readonly needsManualPrice = computed(() =>
    needsManualUnitPrice(this.fuelGrade(), this.fuelPrices()),
  );

  readonly pricesUnavailable = computed(() => this.pricesReady() && this.fuelPrices() == null);

  readonly unitPrice = computed((): number | null => {
    if (this.gas()) {
      const typed = Number(this.gasPrice());
      return typed > 0 ? typed : this.lastUnit();
    }
    const paid = Number(this.paidUnitPrice());
    if (paid > 0) {
      return paid;
    }
    const manual = Number(this.manualUnitPrice());
    return resolveUnitPrice(
      this.fuelGrade(),
      this.fuelPrices(),
      this.lastUnit(),
      Number.isFinite(manual) && manual > 0 ? manual : null,
    );
  });

  readonly litersNum = this.fill.litersNum;
  readonly distanceNum = computed(() => Number(this.distanceKm()) || 0);

  /** The recent average as it will stand once this fill is saved. */
  readonly liveEconomy = computed(() => {
    const d = this.distanceNum();
    const l = this.litersNum();
    if (d <= 0 || l <= 0) {
      return null;
    }
    const carId = this.db.car()?.id;
    const fills = this.db.fillUps().filter((f) => !f.carId || f.carId === carId);
    const id = this.editId() ?? '';
    // These km began at the fill before. On another fuel, they say nothing about this one.
    const before = carId ? previousFillForCar(fills, carId, id || undefined) : undefined;
    if (before && isGas(before) !== this.gas()) {
      return null;
    }
    const segments = computeEconomySegments(fills, this.gas());
    const at = segments.findIndex((s) => s.endId === id);
    const typed = {
      startId: '',
      endId: id,
      distanceKm: d,
      litersPer100Km: (l / d) * 100,
      costPerKm: 0,
      totalCost: 0,
    };
    return recentEconomy([...(at < 0 ? segments : segments.slice(0, at)), typed])!.l100;
  });

  readonly capacityWarn = computed(() => {
    const cap = this.db.car()?.tankCapacityLiters;
    return !this.gas() && cap != null && this.litersNum() > cap
      ? this.i18n.t('fillUp.warn.overCapacity')
      : '';
  });

  readonly usingLastPaid = computed(() => {
    if (this.gas()) {
      return false;
    }
    const grade = this.fuelGrade();
    if (!grade || this.paidUnitPrice()) {
      return false;
    }
    const board = grade === 'custom' ? null : priceForGrade(this.fuelPrices(), grade);
    if (board != null && board > 0) {
      return false;
    }
    const manual = Number(this.manualUnitPrice());
    if (Number.isFinite(manual) && manual > 0) {
      return false;
    }
    return this.lastUnit() != null;
  });

  readonly canSave = computed(() => {
    if (this.logMode() === 'charge') {
      return this.canSaveCharge();
    }
    const distance = this.distanceNum();
    const liters = this.litersNum();
    return (
      Number.isFinite(distance) &&
      distance > 0 &&
      Number.isFinite(liters) &&
      liters > 0 &&
      this.unitPrice() != null &&
      this.grade() != null &&
      /^\d{4}-\d{2}-\d{2}$/.test(this.date()) &&
      !this.saving()
    );
  });

  /** The folded part still says what is in it: a station may come from a receipt or the voice. */
  readonly moreText = computed(() =>
    [this.placeLabel().trim(), this.note().trim()].filter(Boolean).join(' · '),
  );

  readonly chargeEconomy = computed(() => {
    const kWh = Number(this.chargeKWh()) || 0;
    const d = Number(this.chargeDistance()) || 0;
    return kWhPer100Km({ kWh, distanceKm: d > 0 ? d : undefined });
  });

  discardDraft(): void {
    this.draft?.clear();
    window.location.reload();
  }

  private canSaveCharge(): boolean {
    const odo = Number(this.chargeOdo());
    const kWh = Number(this.chargeKWh());
    const cost = Number(this.chargeCost());
    return (
      Number.isFinite(odo) &&
      odo > 0 &&
      Number.isFinite(kWh) &&
      kWh > 0 &&
      Number.isFinite(cost) &&
      cost >= 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(this.date()) &&
      !this.saving()
    );
  }

  constructor() {
    void this.loadPrices();
    const chargeId = this.route.snapshot.queryParamMap.get('chargeId');
    const id = this.route.snapshot.queryParamMap.get('id');
    if (chargeId) {
      this.logMode.set('charge');
      this.loadCharge(chargeId);
    } else if (id) {
      this.load(id);
    } else {
      const lastGrade = lastFuelGrade(this.db.fillUps());
      if (lastGrade) {
        this.fuelGrade.set(lastGrade);
      }
      if (lastFillWasGas(this.db.fillUps())) {
        this.logMode.set('gas');
      }
      const car = this.db.car();
      if (car) {
        this.chargeOdo.set(String(car.currentOdometer));
      }
    }
    if (!this.gasPrice()) {
      this.gasPrice.set(String(lastFillUnitPriceFromHistory(this.db.fillUps(), true) ?? ''));
    }
    this.draft = bindFormDraft(
      this.drafts,
      `fill:${this.db.car()?.id ?? ''}:${chargeId ? chargeId + ':' + this.db.chargeSessions().find((r) => r.id === chargeId)?.updatedAt : id ? id + ':' + this.db.fillUps().find((r) => r.id === id)?.updatedAt : 'new'}`,
      {
        distanceKm: this.distanceKm,
        liters: this.liters,
        amount: this.fill.amount,
        typed: this.fill.typed,
        gasPrice: this.gasPrice,
        fuelGrade: this.fuelGrade,
        date: this.date,
        placeLabel: this.placeLabel,
        note: this.note,
        manualUnitPrice: this.manualUnitPrice,
        paidUnitPrice: this.paidUnitPrice,
        logMode: this.logMode,
        chargeOdo: this.chargeOdo,
        chargeKWh: this.chargeKWh,
        chargeCost: this.chargeCost,
        chargeDistance: this.chargeDistance,
      },
      { userChangesOnly: true },
    );
    this.scan.onApply = (pick) => this.applyReceiptPick(pick);
    this.scan.init();
    this.odoScan.context = () => {
      const car = this.db.car();
      return {
        base: car ? baseOdometerForDistance(car, this.db.fillUps(), this.editId() ?? undefined) : 0,
        current: car?.currentOdometer ?? 0,
        chargeMode: this.logMode() === 'charge',
      };
    };
    this.odoScan.onApply = (km) => this.applyOdometerPick(km);
    this.voice.onApply = (fill) => {
      const changed: string[] = [];
      if (fill.liters != null) {
        this.onLiters(String(fill.liters));
        changed.push('liters');
      } else if (fill.cost != null) {
        this.onAmount(String(fill.cost));
        changed.push('amount');
      }
      const car = this.db.car();
      const spokenOdo = fill.odometerKm;
      if (spokenOdo != null && car) {
        const base = baseOdometerForDistance(
          car,
          this.db.fillUps(),
          this.editId() ?? undefined,
        );
        this.distanceKm.set(String(Math.max(0, spokenOdo - base)));
        this.distanceTouched.set(true);
        this.onDistanceChange();
        changed.push('distanceKm');
      } else if (fill.distanceKm != null) {
        this.distanceKm.set(String(fill.distanceKm));
        this.distanceTouched.set(true);
        this.onDistanceChange();
        changed.push('distanceKm');
      }
      if (fill.fuelGrade) {
        this.fuelGrade.set(fill.fuelGrade);
        this.paidUnitPrice.set('');
        changed.push('fuelGrade');
      }
      // Spoken amount paid: derive the unit price so the saved cost is that amount.
      if (fill.cost != null && fill.liters != null && fill.liters > 0) {
        this.setPaidPrice(Math.round((fill.cost / fill.liters) * 10_000) / 10_000);
        changed.push('manualUnitPrice', 'paidUnitPrice');
      }
      this.draft?.markChanged(...changed);
    };
    void this.maybeSoftStation();
  }

  /** F4: only if geolocation permission already granted — never prompt on open. */
  private async maybeSoftStation(): Promise<void> {
    if (this.editId() || this.editChargeId() || this.logMode() === 'charge') {
      return;
    }
    try {
      if ((await locationPermission()) !== 'granted') {
        return;
      }
      const coords = await getCoords();
      if (!coords) {
        return;
      }
      const list = await nearbyPoi(coords, 'fuel');
      const nearest = list.filter((p) => p.kind === 'fuel')[0];
      if (nearest) {
        this.softStation.set(nearest);
        this.nearbyStations.set(list.filter((p) => p.kind === 'fuel').slice(0, 5));
        this.draft?.acceptProgrammaticChange('placeLabel');
        this.keepFieldInView();
      }
    } catch {
      /* ignore permission / API errors */
    }
  }

  /** The list comes without being asked for, and may push away the field being typed in. */
  private keepFieldInView(): void {
    const field = document.activeElement;
    if (!(field instanceof HTMLInputElement)) {
      return;
    }
    const before = field.getBoundingClientRect().top;
    afterNextRender(
      () => {
        if (Math.abs(field.getBoundingClientRect().top - before) > 1) {
          field.scrollIntoView({ block: 'center' });
        }
      },
      { injector: this.injector },
    );
  }

  useSoftStation(): void {
    const poi = this.softStation();
    if (!poi) {
      return;
    }
    this.selectStation(poi);
    this.softStationDismissed.set(true);
  }

  dismissSoftStation(): void {
    this.softStationDismissed.set(true);
  }

  setLogMode(mode: LogMode): void {
    this.logMode.set(mode);
    this.draft?.markChanged('logMode');
  }

  /** Merge an applied OCR pick into the form — never auto-saves. */
  private applyReceiptPick(pick: ReceiptPick): void {
    if (pick.liters != null) {
      this.onLiters(String(pick.liters));
    } else if (pick.total != null) {
      this.onAmount(String(pick.total));
    }
    // The pump total is what he paid. Derive the unit price from it so the saved
    // cost lands on that total instead of on a board or last-fill price.
    const paid = pick.total != null && pick.liters != null && pick.liters > 0 ? pick.total : null;
    if (paid != null) {
      this.setPaidPrice(Math.round((paid / pick.liters!) * 10_000) / 10_000);
      if (!this.fuelGrade()) {
        this.fuelGrade.set('custom');
      }
      this.draft?.markChanged('manualUnitPrice', 'paidUnitPrice', 'fuelGrade');
      return;
    }
    if (pick.unitPrice != null) {
      this.setPaidPrice(pick.unitPrice);
      if (!this.fuelGrade()) {
        this.fuelGrade.set('custom');
      }
      this.draft?.markChanged('manualUnitPrice', 'paidUnitPrice', 'fuelGrade');
    }
  }

  private setPaidPrice(unit: number): void {
    this.manualUnitPrice.set(String(unit));
    this.paidUnitPrice.set(String(unit));
  }

  /** Another grade or a typed price: what was paid before no longer tells the price. */
  onPriceChange(field: 'fuelGrade' | 'manualUnitPrice'): void {
    this.paidUnitPrice.set('');
    this.draft?.markChanged(field, 'paidUnitPrice');
  }

  /** Merge a confirmed odometer scan into the form — never auto-saves. */
  private applyOdometerPick(km: number): void {
    if (this.logMode() === 'charge') {
      this.chargeOdo.set(String(km));
      this.draft?.markChanged('chargeOdo');
      return;
    }
    const car = this.db.car();
    if (!car) {
      return;
    }
    const base = baseOdometerForDistance(car, this.db.fillUps(), this.editId() ?? undefined);
    this.distanceKm.set(String(Math.max(0, km - base)));
    this.distanceTouched.set(true);
    this.onDistanceChange();
    this.draft?.markChanged('distanceKm');
  }

  loadCharge(id: string): void {
    const row = this.db.chargeSessions().find((c) => c.id === id);
    if (!row) {
      return;
    }
    this.editChargeId.set(id);
    this.chargeOdo.set(String(row.odometer));
    this.chargeKWh.set(String(row.kWh));
    this.chargeCost.set(String(row.cost));
    this.chargeDistance.set(row.distanceKm != null ? String(row.distanceKm) : '');
    this.date.set(row.date);
    this.placeLabel.set(row.placeLabel ?? '');
    this.note.set(row.note ?? '');
  }

  async loadPrices(): Promise<void> {
    this.pricesBusy.set(true);
    this.pricesReady.set(false);
    try {
      const cc = countryFromCurrency(this.db.settings().currency);
      const board = await countryFuelPrices(cc);
      this.fuelPrices.set(board);
      if (board) {
        void this.priceWatch.record(board);
      }
      if (!this.fuelGrade() && this.gradeOptions().length) {
        this.fuelGrade.set(this.gradeOptions()[0]!.grade);
        this.draft?.acceptProgrammaticChange('fuelGrade');
      } else if (!this.fuelGrade() && this.lastUnit()) {
        this.fuelGrade.set('custom');
        this.draft?.acceptProgrammaticChange('fuelGrade');
      }
      this.seedManualPrice();
    } finally {
      this.pricesBusy.set(false);
      this.pricesReady.set(true);
    }
  }

  /** Prefill typed price from last fill when board prices are missing. */
  private seedManualPrice(): void {
    if (this.manualUnitPrice()) {
      return;
    }
    const last = lastFillUnitPriceFromHistory(this.db.fillUps());
    if (last != null && last > 0) {
      this.manualUnitPrice.set(String(last));
      this.draft?.acceptProgrammaticChange('manualUnitPrice');
    }
  }

  load(id: string): void {
    const existing = this.db.fillUps().find((f) => f.id === id);
    const car = this.db.car();
    if (!existing || !car) {
      return;
    }
    this.editId.set(id);
    // Distance is the odometer gap to the fill just below, never a stored copy.
    const base = baseOdometerForDistance(car, this.db.fillUps(), id);
    this.distanceKm.set(String(Math.max(0, existing.odometer - base)));
    this.legacyDistanceEdit.set(false);
    this.fill.setLiters(existing.liters);
    const gas = isGas(existing);
    if (gas) {
      this.logMode.set('gas');
      this.fuelGrade.set(lastFuelGrade(this.db.fillUps()));
    } else {
      this.fuelGrade.set(existing.fuelGrade ?? 'custom');
    }
    if (!gas && existing.unitPrice != null && existing.unitPrice > 0) {
      this.manualUnitPrice.set(String(existing.unitPrice));
    }
    // An old fill keeps the price of its day, whatever the board says now.
    if (existing.cost > 0 && existing.liters > 0) {
      const saved = existing.unitPrice ?? 0;
      let price = saved;
      if (computeFillUpCost(existing.liters, saved) !== existing.cost) {
        // Logged by its amount: the liters were rounded, not the money.
        if (litersForAmount(existing.cost, saved) === existing.liters) {
          this.fill.setAmount(existing.cost);
        } else {
          price = existing.cost / existing.liters;
        }
      }
      (gas ? this.gasPrice : this.paidUnitPrice).set(String(price));
    }
    this.date.set(existing.date);
    this.placeLabel.set(existing.placeLabel ?? '');
    this.note.set(existing.note ?? '');
    this.distanceError.set('');
    this.litersError.set('');
    this.dateError.set('');
    this.locationError.set('');
    this.distanceWarn.set('');
  }

  onDistanceChange(): void {
    this.distanceTouched.set(true);
    this.distanceHighAcked = false;
    this.distanceError.set('');
    this.distanceWarn.set('');
    const car = this.db.car();
    if (!car) {
      return;
    }
    const d = this.distanceNum();
    if (!d) {
      return;
    }
    const result = validateFillDistance(car, this.db.fillUps(), d, this.editId() ?? undefined);
    if (!result.ok && result.errorKey) {
      this.distanceError.set(this.i18n.t(result.errorKey));
    } else if (result.warnKey) {
      this.distanceWarn.set(this.i18n.t(result.warnKey));
    }
  }

  onLiters(value: string): void {
    this.fill.setLiters(value);
    this.litersError.set('');
    this.draft?.markChanged('liters');
  }

  onAmount(value: string): void {
    this.fill.setAmount(value);
    this.litersError.set('');
    this.draft?.markChanged('amount');
  }

  onPlaceLabelInput(event: Event): void {
    this.placeLabel.set((event.target as HTMLInputElement).value);
    this.selectedStationId.set(null);
    this.draft?.markChanged('placeLabel');
  }

  selectStation(poi: NearbyPoi): void {
    this.selectedStationId.set(poi.id);
    this.placeLabel.set(poi.name);
    this.draft?.markChanged('placeLabel');
  }

  async useLocation(): Promise<void> {
    this.locationError.set('');
    this.locationBusy.set(true);
    try {
      const coords = await getCoords();
      if (!coords) {
        this.locationError.set(this.i18n.t('fillUp.locationDenied'));
        this.nearbyStations.set([]);
        this.selectedStationId.set(null);
        return;
      }
      const list = await nearbyPoi(coords, 'fuel');
      const fuel = list.filter((p) => p.kind === 'fuel').slice(0, 5);
      if (!fuel.length) {
        this.locationError.set(this.i18n.t('fillUp.noStations'));
        this.nearbyStations.set([]);
        this.selectedStationId.set(null);
        return;
      }
      this.nearbyStations.set(fuel);
      this.selectedStationId.set(fuel[0]!.id);
      this.placeLabel.set(fuel[0]!.name);
      this.draft?.markChanged('placeLabel');
    } finally {
      this.locationBusy.set(false);
    }
  }

  askDelete(): void {
    this.confirmDelete.set(true);
  }

  async doDelete(): Promise<void> {
    if (this.logMode() === 'charge') {
      const cid = this.editChargeId();
      if (!cid) {
        return;
      }
      await this.db.deleteChargeSession(cid);
      this.confirmDelete.set(false);
      this.draft?.clear();
      await this.router.navigateByUrl('/history/fill-ups');
      return;
    }
    const id = this.editId();
    if (!id) {
      return;
    }
    await this.db.deleteFillUp(id);
    this.confirmDelete.set(false);
    await this.router.navigateByUrl('/');
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (this.canSave()) {
      void this.save();
    }
  }

  onGroupKey(event: KeyboardEvent): void {
    groupKeys(event);
  }

  async save(): Promise<void> {
    if (this.logMode() === 'charge') {
      await this.saveCharge();
      return;
    }
    this.distanceError.set('');
    this.distanceWarn.set('');
    this.litersError.set('');
    this.dateError.set('');

    const distance = this.distanceNum();
    const liters = this.litersNum();
    const unit = this.unitPrice();
    const grade = this.grade();
    const date = this.date();
    const car = this.db.car();
    if (!car || unit == null || !grade) {
      return;
    }
    const cost = this.fill.cost();

    let ok = true;
    const distCheck = validateFillDistance(
      car,
      this.db.fillUps(),
      distance,
      this.editId() ?? undefined,
    );
    if (!distCheck.ok && distCheck.errorKey) {
      this.distanceError.set(this.i18n.t(distCheck.errorKey));
      ok = false;
    } else if (distCheck.warnKey) {
      this.distanceWarn.set(this.i18n.t(distCheck.warnKey));
    }

    if (!Number.isFinite(liters) || liters <= 0) {
      this.litersError.set(this.i18n.t('fillUp.err.liters'));
      ok = false;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.dateError.set(this.i18n.t('fillUp.err.date'));
      ok = false;
    }
    if (!ok) {
      return;
    }
    if (distCheck.warnKey && !this.distanceHighAcked) {
      this.confirmDistanceHigh.set(true);
      return;
    }

    const existing = this.editId()
      ? this.db.fillUps().find((f) => f.id === this.editId())
      : undefined;
    // Editing liters, price or note leaves the odometer reading untouched.
    const odometer =
      existing && !this.distanceTouched()
        ? existing.odometer
        : computeOdometerFromDistance(car, this.db.fillUps(), distance, this.editId() ?? undefined);
    const persistDistance = true;

    const station = this.placeLabel().trim() || undefined;
    const selected = this.fuelNearby().find((p) => p.id === this.selectedStationId());
    const wasFirstReal = !this.editId() && !this.db.fillUps().some(isRealFillUp);
    const sampleMode = this.db.settings().sampleMode === true;

    this.saving.set(true);
    try {
      await this.db.saveFillUp({
        id: this.editId() ?? undefined,
        odometer,
        liters,
        cost,
        unitPrice: unit,
        fuelGrade: grade,
        distanceKm: persistDistance ? distance : undefined,
        date,
        placeLabel: station,
        note: this.note().trim() || undefined,
        lat: selected?.lat,
        lon: selected?.lon,
      });
      this.draft?.clear();
      if (wasFirstReal && !sampleMode) {
        if (!this.db.settings().firstRealFillAt) {
          await this.db.updateSettings({
            firstRealFillAt: new Date().toISOString(),
          });
        }
        this.resetFormAfterFirstSave();
        this.nextDueBanner.set(true);
      } else {
        this.draft?.clear();
        await this.router.navigateByUrl('/fuel');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private async saveCharge(): Promise<void> {
    this.chargeOdoError.set('');
    this.chargeKWhError.set('');
    this.chargeCostError.set('');
    this.dateError.set('');
    const odo = Number(this.chargeOdo());
    const kWh = Number(this.chargeKWh());
    const cost = Number(this.chargeCost());
    const dist = Number(this.chargeDistance());
    const date = this.date();
    let ok = true;
    if (!Number.isFinite(odo) || odo <= 0) {
      this.chargeOdoError.set(this.i18n.t('charge.err.odometer'));
      ok = false;
    }
    if (!Number.isFinite(kWh) || kWh <= 0) {
      this.chargeKWhError.set(this.i18n.t('charge.err.kWh'));
      ok = false;
    }
    if (!Number.isFinite(cost) || cost < 0) {
      this.chargeCostError.set(this.i18n.t('charge.err.cost'));
      ok = false;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.dateError.set(this.i18n.t('fillUp.err.date'));
      ok = false;
    }
    if (!ok || !this.db.car()) {
      return;
    }
    this.saving.set(true);
    try {
      await this.db.saveChargeSession({
        id: this.editChargeId() ?? undefined,
        odometer: odo,
        kWh,
        cost,
        date,
        distanceKm: Number.isFinite(dist) && dist > 0 ? dist : undefined,
        placeLabel: this.placeLabel().trim() || undefined,
        note: this.note().trim() || undefined,
      });
      this.draft?.clear();
      await this.router.navigateByUrl('/history/fill-ups');
    } finally {
      this.saving.set(false);
    }
  }

  confirmDistanceSave(): void {
    this.distanceHighAcked = true;
    this.confirmDistanceHigh.set(false);
    void this.save();
  }

  dismissNextDueBanner(): void {
    this.nextDueBanner.set(false);
  }

  private resetFormAfterFirstSave(): void {
    this.distanceKm.set('');
    this.fill.clear();
    this.paidUnitPrice.set('');
    this.date.set(todayDateOnly());
    this.placeLabel.set('');
    this.note.set('');
    this.dateError.set('');
    this.distanceError.set('');
    this.distanceWarn.set('');
    this.litersError.set('');
    this.locationError.set('');
    this.nearbyStations.set([]);
    this.selectedStationId.set(null);
    this.distanceTouched.set(false);
    this.legacyDistanceEdit.set(false);
    this.editId.set(null);
    const lastGrade = lastFuelGrade(this.db.fillUps());
    if (lastGrade) {
      this.fuelGrade.set(lastGrade);
    } else if (this.gradeOptions().length) {
      this.fuelGrade.set(this.gradeOptions()[0]!.grade);
    } else if (this.lastUnit()) {
      this.fuelGrade.set('custom');
    } else {
      this.fuelGrade.set(null);
    }
    const last = lastFillUnitPriceFromHistory(this.db.fillUps());
    this.manualUnitPrice.set(last != null && last > 0 ? String(last) : '');
  }
}
