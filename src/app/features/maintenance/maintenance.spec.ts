import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../data/db';
import { PART_INTERVALS } from '../../domain/part-intervals';
import { I18n } from '../../i18n/i18n';
import { MaintenancePage } from './maintenance';

describe('the next service the form suggests', () => {
  const byKm = Object.entries(PART_INTERVALS).filter(([, every]) => every?.km != null);
  const [[partA, everyA], [partB, everyB]] = [
    byKm[0]!,
    byKm.find(([, every]) => every!.km !== byKm[0]![1]!.km)!,
  ];

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [MaintenancePage],
      providers: [
        provideRouter([]),
        {
          provide: Db,
          useValue: {
            car: signal({ id: 'c1', currentOdometer: 10_000 }),
            settings: signal({ currency: 'EGP' }),
            maintenance: signal([]),
            catalog: signal([]),
          },
        },
        { provide: I18n, useValue: { t: (key: string) => key, language: () => 'en' } },
      ],
    });
    // The page itself is not under test, only the form behind it.
    TestBed.overrideComponent(MaintenancePage, { set: { template: '', imports: [] } });
  });

  function form(): { page: MaintenancePage; pick(part: string): void } {
    const fixture = TestBed.createComponent(MaintenancePage);
    return {
      page: fixture.componentInstance,
      pick: (part) => {
        fixture.componentInstance.partId.set(part);
        fixture.detectChanges();
      },
    };
  }

  it('follows the part when another one is picked', () => {
    const { page, pick } = form();
    pick(partA!);
    expect(Number(page.dueKm())).toBe(10_000 + everyA!.km!);
    pick(partB!);
    expect(Number(page.dueKm())).toBe(10_000 + everyB!.km!);
    pick('a-part-nobody-knows');
    expect(page.dueKm()).toBe('');
    expect(page.dueDate()).toBe('');
  });

  it('leaves what the user typed, or emptied, alone', () => {
    const { page, pick } = form();
    pick(partA!);
    page.dueKm.set('');
    page.dueDate.set('');
    pick(partA!);
    expect(page.dueKm()).toBe('');
    page.dueKm.set('12345');
    pick(partB!);
    expect(page.dueKm()).toBe('12345');
  });
});
