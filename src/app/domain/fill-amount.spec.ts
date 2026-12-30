import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { FillAmount, litersForAmount } from './fill-amount';

describe('FillAmount', () => {
  it('works the liters out of the amount and keeps the amount exact', () => {
    const fill = new FillAmount(() => 24);
    fill.setAmount('500');
    expect(fill.litersNum()).toBe(20.83);
    expect(fill.litersText()).toBe('20.83');
    // 20.83 × 24 is 499.92, but 500 left the wallet.
    expect(fill.cost()).toBe(500);
  });

  it('works the amount out of the liters', () => {
    const fill = new FillAmount(() => 24);
    fill.setLiters('40');
    expect(fill.amountText()).toBe('960');
    expect(fill.cost()).toBe(960);
  });

  it('keeps what was typed when the price changes', () => {
    const price = signal<number | null>(20);
    const fill = new FillAmount(() => price());
    fill.setAmount('600');
    expect(fill.litersNum()).toBe(30);
    price.set(24);
    expect([fill.litersNum(), fill.cost()]).toEqual([25, 600]);
    fill.setLiters('10');
    price.set(20);
    expect([fill.litersNum(), fill.cost()]).toEqual([10, 200]);
  });

  it('shows nothing rather than a guess without a price', () => {
    const fill = new FillAmount(() => null);
    fill.setAmount('500');
    expect(fill.litersText()).toBe('');
    expect(litersForAmount(500, 0)).toBe(0);
    fill.setLiters('20');
    expect(fill.amountText()).toBe('');
  });
});
