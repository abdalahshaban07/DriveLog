import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Db } from '../../../../data/db';
import { countryFuelPrices } from '../../../../data/remote';
import { countryFromCurrency } from '../../../../domain/country';
import { todayDateOnly } from '../../../../domain/dues';
import { FillAmount } from '../../../../domain/fill-amount';
import {
  lastFillUnitPriceFromHistory,
  lastFillWasGas,
  lastFuelGrade,
  needsManualUnitPrice,
  resolveUnitPrice,
} from '../../../../domain/fill-up-cost';
import {
  computeOdometerFromDistance,
  validateFillDistance,
} from '../../../../domain/fill-up-distance';
import type { FuelGrade } from '../../../../domain/models';
import { I18n } from '../../../../i18n/i18n';
import type { MsgKey } from '../../../../i18n/en';
import { buildGradeOptions } from '../../../../ui/fuel-grade-selector';
import { NumericField } from '../../../../ui/numeric-field';
import { PrimaryButton } from '../../../../ui/primary-button';
import { PriceWatch } from '../../../../pwa/price-watch';
import { VoiceLog } from '../../../voice/voice-log';
import { VoiceLogState } from '../../../voice/voice-log-state';

const GRADE_KEYS: Record<FuelGrade, MsgKey> = {
  gasoline92: 'home.fuel92',
  gasoline95: 'home.fuel95',
  diesel: 'home.fuelDiesel',
  solar: 'home.fuelSolar',
  cng: 'fillUp.grade.cng',
  custom: 'fillUp.lastPaid',
};

@Component({
  selector: 'app-quick-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NumericField, PrimaryButton, RouterLink, VoiceLog],
  providers: [VoiceLogState],
  templateUrl: './quick-log.html',
  styleUrl: './quick-log.scss',
})
export class QuickLog {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly saved = output<void>();
  readonly voice = inject(VoiceLogState);
  private readonly priceWatch = inject(PriceWatch);

  readonly distanceKm = signal('');
  readonly fill = new FillAmount(() => this.unitPrice());
  /** Asks for what the car took last time. The full form is there for the other fuel. */
  readonly gas = signal(lastFillWasGas(this.db.fillUps()));
  readonly fuelGrade = signal<FuelGrade | null>(lastFuelGrade(this.db.fillUps()));
  readonly saving = signal(false);
  readonly error = signal('');
  readonly fuelPrices = signal<Awaited<ReturnType<typeof countryFuelPrices>>>(null);
  readonly pricesReady = signal(false);
  readonly manualUnitPrice = signal('');
  readonly gasPrice = signal(String(lastFillUnitPriceFromHistory(this.db.fillUps(), true) ?? ''));
  /** What a liter really cost, from the spoken amount. Beats the board. */
  readonly paidUnitPrice = signal<number | null>(null);

  readonly lastUnit = computed(() => lastFillUnitPriceFromHistory(this.db.fillUps()));
  readonly gradeOptions = computed(() => buildGradeOptions(this.fuelPrices(), GRADE_KEYS));
  readonly needsManualPrice = computed(() =>
    needsManualUnitPrice(this.fuelGrade(), this.fuelPrices()),
  );
  readonly pricesUnavailable = computed(
    () => this.pricesReady() && this.fuelPrices() == null,
  );
  readonly unitPrice = computed((): number | null => {
    if (this.gas()) {
      return Number(this.gasPrice()) || null;
    }
    const paid = this.paidUnitPrice();
    if (paid != null) {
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
  readonly distanceNum = computed(() => Number(this.distanceKm()) || 0);
  readonly canSave = computed(
    () =>
      this.distanceNum() > 0 &&
      this.fill.litersNum() > 0 &&
      this.unitPrice() != null &&
      (this.gas() || this.fuelGrade() != null) &&
      !this.saving(),
  );

  constructor() {
    this.voice.onApply = (fill) => {
      // Speech is about liters and petrol grades.
      if (fill.liters != null || fill.fuelGrade) {
        this.gas.set(false);
      }
      if (fill.liters != null) {
        this.fill.setLiters(fill.liters);
      } else if (fill.cost != null) {
        this.fill.setAmount(fill.cost);
      }
      if (fill.distanceKm != null) {
        this.distanceKm.set(String(fill.distanceKm));
      }
      if (fill.fuelGrade) {
        this.fuelGrade.set(fill.fuelGrade);
        this.paidUnitPrice.set(null);
      }
      // Spoken amount paid: derive the unit price so the saved cost is that amount.
      if (fill.cost != null && fill.liters != null && fill.liters > 0) {
        const paid = Math.round((fill.cost / fill.liters) * 10_000) / 10_000;
        this.manualUnitPrice.set(String(paid));
        this.paidUnitPrice.set(paid);
      }
    };
    void this.loadPrices();
  }

  async loadPrices(): Promise<void> {
    try {
      const cc = countryFromCurrency(this.db.settings().currency);
      const board = await countryFuelPrices(cc);
      this.fuelPrices.set(board);
      if (board) {
        void this.priceWatch.record(board);
      }
      if (!this.fuelGrade() && this.gradeOptions().length) {
        this.fuelGrade.set(this.gradeOptions()[0]!.grade);
      }
      if (!this.manualUnitPrice()) {
        const last = this.lastUnit();
        if (last != null && last > 0) {
          this.manualUnitPrice.set(String(last));
        }
      }
    } finally {
      this.pricesReady.set(true);
    }
  }

  async save(): Promise<void> {
    this.error.set('');
    const car = this.db.car();
    const grade = this.gas() ? 'cng' : this.fuelGrade();
    const unit = this.unitPrice();
    if (!car || !grade || unit == null) return;

    const distCheck = validateFillDistance(car, this.db.fillUps(), this.distanceNum());
    if (!distCheck.ok && distCheck.errorKey) {
      this.error.set(this.i18n.t(distCheck.errorKey));
      return;
    }

    const odometer = computeOdometerFromDistance(
      car,
      this.db.fillUps(),
      this.distanceNum(),
    );
    this.saving.set(true);
    try {
      await this.db.saveFillUp({
        odometer,
        liters: this.fill.litersNum(),
        cost: this.fill.cost(),
        unitPrice: unit,
        fuelGrade: grade,
        distanceKm: this.distanceNum(),
        date: todayDateOnly(),
      });
      this.distanceKm.set('');
      this.fill.clear();
      this.paidUnitPrice.set(null);
      this.saved.emit();
    } catch {
      this.error.set(this.i18n.t('home.quickAdd.error'));
    } finally {
      this.saving.set(false);
    }
  }
}
