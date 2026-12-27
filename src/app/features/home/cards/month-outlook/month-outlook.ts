import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { isNative } from '../../../../core/platform';
import { Db } from '../../../../data/db';
import { fuelUseCompare, type FuelUseReason } from '../../../../domain/economy';
import { buildMonthShare, monthShareIsEmpty } from '../../../../domain/month-share';
import { buildMonthOutlook } from '../../../../domain/recommendations';
import { isRealFillUp } from '../../../../domain/setup-checklist';
import type { MsgKey } from '../../../../i18n/en';
import { I18n } from '../../../../i18n/i18n';

/** Spend so far, where the month is heading, why fuel use moved, and the share action. */
@Component({
  selector: 'app-month-outlook',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './month-outlook.html',
  styleUrl: './month-outlook.scss',
})
export class MonthOutlookCard {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);

  readonly visible = computed(
    () =>
      this.db.settings().sampleMode === true ||
      this.db.fillUps().some(isRealFillUp) ||
      this.canShareMonth(),
  );
  readonly monthOutlook = computed(() =>
    buildMonthOutlook(
      this.db.fillUps(),
      this.db.maintenance(),
      this.db.breakdowns(),
      this.db.otherExpenses(),
    ),
  );
  readonly monthShare = computed(() =>
    buildMonthShare(
      this.db.fillUps(),
      this.db.maintenance(),
      this.db.breakdowns(),
      this.db.otherExpenses(),
    ),
  );
  readonly canShareMonth = computed(() => !monthShareIsEmpty(this.monthShare()));
  readonly shareNote = signal('');
  /** Liters so far vs the same days last month, with a reason when we can name one. */
  readonly fuelUse = computed(() => fuelUseCompare(this.db.fillUps()));

  async shareMonth(): Promise<void> {
    const text = this.monthShareText();
    if (!text) {
      return;
    }
    this.shareNote.set('');
    const title = text.split('\n')[0] ?? '';
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    try {
      if (isNative()) {
        await (await import('../../../../core/native-files')).shareText(title, text);
        return;
      }
      if (typeof nav.share === 'function') {
        await nav.share({ title, text });
        return;
      }
      await this.copyMonth(text);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      try {
        await this.copyMonth(text);
      } catch {
        this.shareNote.set(this.i18n.t('home.shareMonthFailed'));
      }
    }
  }

  private async copyMonth(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    this.shareNote.set(this.i18n.t('home.shareMonthCopied'));
  }

  private monthShareText(): string | null {
    const share = this.monthShare();
    if (monthShareIsEmpty(share)) {
      return null;
    }
    const month = this.i18n.formatDate(`${share.prefix}-01`, { month: 'long', year: 'numeric' });
    const car = this.db.car()?.nickname?.trim();
    const lines = [car ? this.i18n.t('share.monthTitle', { month, car }) : month];
    if (share.fillCount) {
      lines.push(this.i18n.t('share.fills', { count: share.fillCount }));
      lines.push(
        this.i18n.t('share.liters', {
          liters: this.i18n.formatNumber(share.liters, { maximumFractionDigits: 1 }),
        }),
      );
      lines.push(this.i18n.t('share.fuel', { amount: this.formatMoney(share.fuelCost) }));
      if (share.km != null) {
        lines.push(
          this.i18n.t('share.km', {
            km: this.i18n.formatNumber(Math.round(share.km), { maximumFractionDigits: 0 }),
          }),
        );
      }
    }
    if (share.maintenanceCount) {
      lines.push(
        this.i18n.t('share.maintenance', {
          count: share.maintenanceCount,
          amount: this.formatMoney(share.maintenanceCost),
        }),
      );
    }
    if (share.otherCount) {
      lines.push(
        this.i18n.t('share.other', {
          count: share.otherCount,
          amount: this.formatMoney(share.otherCost),
        }),
      );
    }
    if (share.breakdownCount) {
      lines.push(
        this.i18n.t('share.breakdowns', {
          count: share.breakdownCount,
          amount: this.formatMoney(share.breakdownCost),
        }),
      );
    }
    lines.push(this.i18n.t('share.total', { amount: this.formatMoney(share.total) }));
    return lines.join('\n');
  }

  formatMoney(value: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, 0);
  }

  /** End-of-month projection compared with last month's total. */
  monthVsLast(): { pct: number; tone: 'up' | 'down' | 'same' } | null {
    const outlook = this.monthOutlook();
    if (outlook.previous <= 0 || outlook.projected == null) {
      return null;
    }
    const pct = Math.round(((outlook.projected - outlook.previous) / outlook.previous) * 100);
    if (Math.abs(pct) < 3) {
      return { pct, tone: 'same' };
    }
    return { pct, tone: pct > 0 ? 'up' : 'down' };
  }

  fuelUseWhy(): string | null {
    const use = this.fuelUse();
    if (!use?.reason || !use.direction) {
      return null;
    }
    return this.i18n.t(fuelUseWhyKey(use.direction, use.reason));
  }

  /** Same-day window the distance and liter lines are comparing. */
  fuelUseWindow(): string | null {
    const use = this.fuelUse();
    if (!use) {
      return null;
    }
    const month = (iso: string) => this.i18n.formatDate(iso, { month: 'long' });
    return this.i18n.t('home.useWindow', {
      day: Number(use.currentEnd.slice(8, 10)),
      month: month(use.currentEnd),
      prevDay: Number(use.previousEnd.slice(8, 10)),
      prevMonth: month(use.previousEnd),
    });
  }

  fuelUseKm(value: number): string {
    return this.i18n.formatNumber(Math.round(value), { maximumFractionDigits: 0 });
  }

  fuelUseLiters(value: number): string {
    return this.i18n.formatNumber(value, { maximumFractionDigits: 1 });
  }

  monthVsLastLabel(): string | null {
    const vs = this.monthVsLast();
    if (!vs) {
      return null;
    }
    if (vs.tone === 'same') {
      return this.i18n.t('home.monthFuelDelta.same');
    }
    const abs = this.i18n.formatNumber(Math.abs(vs.pct), { maximumFractionDigits: 0 });
    return vs.tone === 'up'
      ? this.i18n.t('home.monthFuelDelta.up', { pct: abs })
      : this.i18n.t('home.monthFuelDelta.down', { pct: `-${abs}` });
  }

  monthPace(elapsedDays: number, daysInMonth: number): number {
    if (daysInMonth <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, Math.round((elapsedDays / daysInMonth) * 100)));
  }
}

function fuelUseWhyKey(direction: 'up' | 'down', reason: FuelUseReason): MsgKey {
  if (direction === 'up') {
    switch (reason) {
      case 'distance':
        return 'home.useWhy.up.distance';
      case 'rate':
        return 'home.useWhy.up.rate';
      case 'both':
        return 'home.useWhy.up.both';
      case 'distanceDespiteRate':
        return 'home.useWhy.up.distanceDespiteRate';
      case 'rateDespiteDistance':
        return 'home.useWhy.up.rateDespiteDistance';
      default: {
        const exhaustive: never = reason;
        return exhaustive;
      }
    }
  }
  switch (reason) {
    case 'distance':
      return 'home.useWhy.down.distance';
    case 'rate':
      return 'home.useWhy.down.rate';
    case 'both':
      return 'home.useWhy.down.both';
    case 'distanceDespiteRate':
      return 'home.useWhy.down.distanceDespiteRate';
    case 'rateDespiteDistance':
      return 'home.useWhy.down.rateDespiteDistance';
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
