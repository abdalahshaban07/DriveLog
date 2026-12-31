import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../data/db';
import { I18n } from '../i18n/i18n';
import { AutoBackup } from '../pwa/auto-backup';
import { NavFacts } from './nav-facts';

const inDays = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const service = (id: string, dueDate: string) => ({
  id,
  carId: 'c1',
  type: 'other',
  date: inDays(-200),
  odometer: 9000,
  partDefinitionId: `part-${id}`,
  partModel: id,
  dueDate,
});

describe('NavFacts', () => {
  const car = signal<object | null>(null);
  const maintenance = signal<object[]>([]);
  const vehicleDocuments = signal<object[]>([]);
  const fillUps = signal<object[]>([]);
  const overdue = signal(false);

  beforeEach(() => {
    car.set({ id: 'c1', currentOdometer: 10_000 });
    maintenance.set([]);
    vehicleDocuments.set([]);
    fillUps.set([]);
    overdue.set(false);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Db,
          useValue: {
            car,
            maintenance,
            vehicleDocuments,
            fillUps,
            settings: signal({}),
            catalog: signal([]),
          },
        },
        { provide: AutoBackup, useValue: { overdue } },
        {
          provide: I18n,
          useValue: {
            t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
            formatDate: (date: string) => date,
          },
        },
      ],
    });
  });

  it('says nothing without a car or without records', () => {
    car.set(null);
    let facts = TestBed.inject(NavFacts);
    expect([facts.service(), facts.serviceLate(), facts.more()]).toEqual([0, false, false]);
    car.set({ id: 'c1', currentOdometer: 10_000 });
    facts = TestBed.inject(NavFacts);
    expect([facts.lastFill(), facts.nextService(), facts.nextPaper()]).toEqual([null, null, null]);
  });

  it('counts the services that are close or late, and not the far ones', () => {
    const facts = TestBed.inject(NavFacts);
    maintenance.set([service('far', inDays(200)), service('soon', inDays(3))]);
    expect(facts.service()).toBe(1);
    expect(facts.serviceLate()).toBe(false);
    maintenance.update((list) => [...list, service('late', inDays(-3))]);
    expect(facts.service()).toBe(2);
    expect(facts.serviceLate()).toBe(true);
    expect(facts.nextService()).toContain('add.next');
  });

  it('marks More for a paper that runs out or a missed weekly copy', () => {
    const facts = TestBed.inject(NavFacts);
    car.set({ id: 'c1', currentOdometer: 10_000, licenseExpiry: inDays(300) });
    expect(facts.more()).toBe(false);
    car.set({ id: 'c1', currentOdometer: 10_000, licenseExpiry: inDays(5) });
    expect(facts.more()).toBe(true);
    expect(facts.nextPaper()).toBe('vault.daysLeft {"days":5}');
    car.set({ id: 'c1', currentOdometer: 10_000 });
    overdue.set(true);
    expect(facts.more()).toBe(true);
  });

  it('reminds of the last fill-up by its date, not by its place in the list', () => {
    fillUps.set([{ date: '2026-12-28' }, { date: '2026-12-30' }, { date: '2026-12-01' }]);
    expect(TestBed.inject(NavFacts).lastFill()).toBe('add.last {"date":"2026-12-30"}');
  });
});
