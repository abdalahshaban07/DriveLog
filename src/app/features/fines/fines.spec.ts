import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../data/db';
import { todayDateOnly } from '../../domain/dues';
import type { OtherExpense } from '../../domain/models';
import { I18n } from '../../i18n/i18n';
import { FinesPage } from './fines';

describe('the fines page', () => {
  const fines = signal<OtherExpense[]>([]);
  const settings = signal({ currency: 'EGP' });
  let saved: Partial<OtherExpense>[];

  beforeEach(() => {
    saved = [];
    fines.set([]);
    settings.set({ currency: 'EGP' });
    TestBed.configureTestingModule({
      imports: [FinesPage],
      providers: [
        provideRouter([]),
        {
          provide: Db,
          useValue: {
            car: signal({ id: 'c1', plate: '123 ABC' }),
            settings,
            fines,
            vehicleDocuments: () => [],
            fillUps: () => [],
            maintenance: () => [],
            breakdowns: () => [],
            catalog: () => [],
            preTripChecks: () => [],
            parts: () => [],
            partOverrides: () => [],
            chargeSessions: () => [],
            saveOtherExpense: async (row: Partial<OtherExpense>) => void saved.push(row),
          },
        },
        {
          provide: I18n,
          useValue: {
            t: (key: string) => key,
            language: () => 'en',
            dir: () => 'ltr',
            formatDate: String,
            formatNumber: String,
            formatMoney: (n: number) => String(n),
          },
        },
      ],
    });
  });

  const fine = (id: string, state: 'unpaid' | 'paid', amount: number): OtherExpense => ({
    id,
    carId: 'c1',
    label: id,
    amount,
    date: '2026-10-01',
    fineDate: '2026-10-01',
    fine: state,
    createdAt: id,
    updatedAt: id,
  });

  it('saves a new fine as unpaid, and refuses one without an amount', async () => {
    const page = TestBed.createComponent(FinesPage).componentInstance;
    await page.save();
    expect(page.amountError()).toBe('fines.err.amount');
    page.amount.set('300');
    page.date.set('2026-11-05');
    await page.save();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      label: 'fines.defaultLabel',
      amount: 300,
      fine: 'unpaid',
      fineDate: '2026-11-05',
    });
  });

  it('counts only what is still owed, and pays with today as the date', async () => {
    fines.set([fine('a', 'unpaid', 300), fine('b', 'unpaid', 200), fine('c', 'paid', 900)]);
    const page = TestBed.createComponent(FinesPage).componentInstance;
    expect(page.owed()).toBe(500);
    await page.pay(fines()[0]!);
    expect(saved[0]).toMatchObject({
      id: 'a',
      fine: 'paid',
      date: todayDateOnly(),
      fineDate: '2026-10-01',
    });
  });

  it('keeps the payment day when a paid fine is corrected', async () => {
    fines.set([{ ...fine('c', 'paid', 900), date: '2026-12-01' }]);
    const page = TestBed.createComponent(FinesPage).componentInstance;
    page.startEdit(fines()[0]!);
    page.amount.set('950');
    await page.save();
    expect(saved[0]).toMatchObject({
      id: 'c',
      amount: 950,
      fine: 'paid',
      date: '2026-12-01',
      fineDate: '2026-10-01',
    });
  });

  it('links to the Egyptian site only for a car in Egypt', () => {
    const fixture = TestBed.createComponent(FinesPage);
    fixture.detectChanges();
    const link = () => (fixture.nativeElement as HTMLElement).querySelector('a.cta');
    expect(link()?.getAttribute('href')).toBe('https://ppo.gov.eg/');
    settings.set({ currency: 'SAR' });
    fixture.detectChanges();
    expect(link()).toBeNull();
  });
});
