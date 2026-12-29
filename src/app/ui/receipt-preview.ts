import {
  ChangeDetectionStrategy,
  Component,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { MotionPolicy } from './motion/motion-policy';
import { I18n } from '../i18n/i18n';

@Component({
  selector: 'app-receipt-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="receipt" role="status" aria-live="polite" [attr.aria-label]="i18n.t('fillUp.receipt')">
      @if (liters() > 0 && unitPrice() != null) {
        <span class="receipt-math" dir="ltr">
          {{
            i18n.formatNumber(liters(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          }}
          ×
          {{
            i18n.formatNumber(unitPrice()!, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 3,
            })
          }}
        </span>
        <strong class="receipt-total" dir="ltr" [class.metric-flash]="flash()">{{
          formatMoney(displayTotal())
        }}</strong>
      } @else {
        <p class="receipt__hint">{{ i18n.t('fillUp.receiptHint') }}</p>
      }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .receipt {
      min-height: var(--tap);
      padding: 0 var(--space-3);
      border-radius: calc(var(--radius) - 2px);
      background: var(--card-dark);
      color: var(--card-dark-text);
      border: 0;
      display: flex;
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      overflow: hidden;
    }
    .receipt-math {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.75rem;
      font-weight: 600;
      color: color-mix(in srgb, var(--card-dark-text) 72%, transparent);
    }
    .receipt-total {
      flex: none;
      font-variant-numeric: tabular-nums;
      font-size: 0.9rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.1;
      white-space: nowrap;
      transition: opacity var(--motion-fast) var(--ease-out);
    }
    .receipt__hint {
      width: 100%;
      margin: 0;
      color: var(--card-dark-text);
      font-size: 0.8rem;
      font-weight: 700;
      line-height: 1.3;
      text-align: center;
    }
  `,
})
export class ReceiptPreview {
  readonly i18n = inject(I18n);
  private readonly policy = inject(MotionPolicy);

  readonly liters = input(0);
  readonly unitPrice = input<number | null>(null);
  readonly currency = input('EGP');
  readonly flash = signal(false);
  readonly displayTotal = signal(0);

  readonly total = computed(() => {
    const l = this.liters();
    const u = this.unitPrice();
    if (!Number.isFinite(l) || u == null) {
      return 0;
    }
    return Math.round(l * u * 100) / 100;
  });

  private debounceTimer = 0;
  /** Goes up with every new count, so an older one stops. */
  private run = 0;

  constructor() {
    afterNextRender(() => {
      this.displayTotal.set(this.total());
    });
    effect(() => {
      const next = this.total();
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        this.animateTotal(next);
      }, 300);
    });
  }

  private animateTotal(target: number): void {
    if (!this.policy.allowAnime('receipt')) {
      this.displayTotal.set(target);
      return;
    }
    const from = this.displayTotal();
    if (from === target) {
      return;
    }
    this.flash.set(true);
    window.setTimeout(() => this.flash.set(false), 220);
    const run = ++this.run;
    const start = performance.now();
    const step = (now: number): void => {
      if (run !== this.run) {
        return;
      }
      const t = Math.min(1, Math.max(0, now - start) / 420);
      const value = from + (target - from) * (1 - (1 - t) ** 3);
      this.displayTotal.set(t < 1 ? Math.round(value * 100) / 100 : target);
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  }

  formatMoney(value: number): string {
    return this.i18n.formatMoney(value, this.currency(), 2);
  }
}
