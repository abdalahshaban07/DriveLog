import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../data/db';
import type { LocalDue } from '../domain/reminder-plan';
import { I18n } from '../i18n/i18n';
import { GLANCE_KEY, GlanceSource } from './glance';
import { ReminderSource } from './reminder-source';

describe('what shows while the app is closed', () => {
  const car = signal<{ nickname: string; currentOdometer: number } | null>(null);
  const dues = signal<LocalDue[]>([]);

  beforeEach(() => {
    localStorage.clear();
    car.set({ nickname: 'Corolla', currentOdometer: 48_231 });
    dues.set([]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Db,
          useValue: { car, settings: signal({ currency: 'EGP' }), fillUps: signal([]) },
        },
        { provide: ReminderSource, useValue: { localDues: dues } },
        {
          provide: I18n,
          useValue: {
            language: () => 'en',
            t: (key: string, params?: object) => key + (params ? JSON.stringify(params) : ''),
            formatNumber: (n: number) => String(n),
            formatDate: () => 'a date',
            formatMoney: (n: number, currency: string) => `${n} ${currency}`,
          },
        },
      ],
    });
  });

  const saved = () => JSON.parse(localStorage.getItem(GLANCE_KEY) ?? 'null');

  it('follows the car, and is gone with it', () => {
    TestBed.inject(GlanceSource).start();
    TestBed.tick();
    expect(saved()).toEqual({ lang: 'en', km: 48_231, title: 'Corolla', next: '' });
    car.set({ nickname: 'Corolla', currentOdometer: 48_500 });
    TestBed.tick();
    expect(saved().km).toBe(48_500);
    car.set(null);
    TestBed.tick();
    expect(localStorage.getItem(GLANCE_KEY)).toBeNull();
  });

  it('says what is due by km, by date, or by both', () => {
    const { glance } = TestBed.inject(GlanceSource);
    dues.set([{ id: 'a', label: 'Oil', dueKm: 50_000 }]);
    expect(glance()!.next).toContain('glance.nextKm');
    dues.set([{ id: 'a', label: 'Licence', dueDate: '2027-01-20' }]);
    expect(glance()!.next).toContain('glance.nextDate');
    dues.set([{ id: 'a', label: 'Oil', dueKm: 50_000, dueDate: '2027-01-20' }]);
    expect(glance()!.next).toContain('glance.nextBoth');
  });

  it('says so when it is already late', () => {
    const { glance } = TestBed.inject(GlanceSource);
    dues.set([{ id: 'a', label: 'Oil', dueKm: 50_000 }]);
    expect(glance()!.next).not.toContain('glance.late');
    dues.set([{ id: 'a', label: 'Oil', dueKm: 48_000 }]);
    expect(glance()!.next).toContain('glance.late');
    dues.set([{ id: 'a', label: 'Licence', dueDate: '2020-01-20' }]);
    expect(glance()!.next).toContain('glance.late');
  });

  it('shows no average in the widget before there is one', () => {
    const texts = TestBed.inject(GlanceSource).widget()!;
    expect(texts.average).toBe('—');
    expect(texts.month).toBe('0 EGP');
    expect(texts.rtl).toBe(false);
  });
});
