import { computed, signal } from '@angular/core';
import { computeFillUpCost } from './fill-up-cost';

/** Liters the pump gives for an amount of money, as its screen shows them. */
export function litersForAmount(amount: number, unitPrice: number | null): number {
  if (!(amount > 0) || unitPrice == null || !(unitPrice > 0)) {
    return 0;
  }
  return Math.round((amount / unitPrice) * 100) / 100;
}

/**
 * Liters and money of one fill. The one typed last is what happened at the pump, and
 * the other follows from the price: "fill it with 500" saves a cost of exactly 500.
 */
export class FillAmount {
  readonly liters = signal('');
  readonly amount = signal('');
  readonly typed = signal<'liters' | 'amount'>('liters');

  constructor(private readonly unitPrice: () => number | null) {}

  readonly litersNum = computed(() =>
    this.typed() === 'amount'
      ? litersForAmount(Number(this.amount()), this.unitPrice())
      : Number(this.liters()) || 0,
  );

  readonly cost = computed(() =>
    this.typed() === 'amount'
      ? Math.round((Number(this.amount()) || 0) * 100) / 100
      : computeFillUpCost(this.litersNum(), this.unitPrice() ?? 0),
  );

  /** What the two fields show: the typed one as typed, the other worked out. */
  readonly litersText = computed(() =>
    this.typed() === 'amount' ? asText(this.litersNum()) : this.liters(),
  );
  readonly amountText = computed(() =>
    this.typed() === 'amount' ? this.amount() : asText(this.cost()),
  );

  setLiters(value: string | number): void {
    this.liters.set(String(value));
    this.typed.set('liters');
  }

  setAmount(value: string | number): void {
    this.amount.set(String(value));
    this.typed.set('amount');
  }

  clear(): void {
    this.amount.set('');
    this.setLiters('');
  }
}

function asText(value: number): string {
  return value > 0 ? String(value) : '';
}
