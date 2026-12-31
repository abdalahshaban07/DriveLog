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

  it('saves every part of a visit together, with what they share', async () => {
    const db = TestBed.inject(Db) as unknown as Record<string, unknown>;
    (db['catalog'] as ReturnType<typeof signal>).set(
      [partA, partB].map((id) => ({ id, i18nKey: id, source: 'system', active: true })),
    );
    const visits: Record<string, unknown>[][] = [];
    db['saveMaintenanceVisit'] = async (rows: Record<string, unknown>[]) => void visits.push(rows);
    db['updateSettings'] = async () => undefined;
    const { page, pick } = form();
    pick(partA!);
    page.cost.set('800');
    page.odometer.set('10200');
    page.note.set('Shop A');
    page.addExtra();
    expect(page.canSave()).toBe(false);
    expect(page.freeOptions()[1]!.map((o) => o.value)).toEqual([partB]);
    page.setExtraPart(0, partB!);
    page.setExtra(0, { cost: '150', brand: 'Bosch' });
    expect(Number(page.extras()[0]!.dueKm)).toBe(10_000 + everyB!.km!);
    expect(page.visitTotal()).toBe(950);
    await page.save();
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject([
      { partDefinitionId: partA, cost: 800, odometer: 10_200, note: 'Shop A' },
      { partDefinitionId: partB, cost: 150, odometer: 10_200, note: 'Shop A', partModel: 'Bosch' },
    ]);
    expect(page.extras()).toEqual([]);
  });

  it('opens the form only when asked, and keeps what was typed when it is closed', () => {
    const { page } = form();
    expect(page.formOpen()).toBe(false);
    page.openRow.set('m1');
    page.openForm();
    expect([page.formOpen(), page.openRow()]).toEqual([true, null]);
    page.cost.set('700');
    page.closeForm();
    expect([page.formOpen(), page.cost()]).toEqual([false, '700']);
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
