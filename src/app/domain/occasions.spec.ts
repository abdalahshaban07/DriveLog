import { describe, expect, it } from 'vitest';
import {
  dueAroundFeast,
  begunPeriods,
  isRamadan,
  lastPeriod,
  nearOccasion,
  occasions,
  type OccasionId,
} from './occasions';

const dates = (today: string, id: OccasionId, country = 'EG') =>
  occasions(today, country)
    .filter((o) => o.id === id)
    .map((o) => `${o.from}..${o.to}`);

describe('occasions', () => {
  it('knows the hijri ones without the internet', () => {
    expect(dates('2027-01-01', 'ramadan')).toContain('2027-02-08..2027-03-08');
    expect(dates('2027-01-01', 'fitr')).toContain('2027-03-09..2027-03-11');
    expect(dates('2027-01-01', 'adha')).toContain('2027-05-16..2027-05-19');
    expect(dates('2026-06-01', 'adha')).toContain('2026-05-27..2026-05-30');
  });

  it('knows the ones of the solar year, and which are only Egypt’s', () => {
    expect(dates('2027-01-01', 'spring')).toEqual([
      '2026-04-13..2026-04-13',
      '2027-05-03..2027-05-03',
      '2028-04-17..2028-04-17',
    ]);
    expect(dates('2027-01-01', 'spring', 'US')).toEqual([]);
    expect(dates('2027-01-01', 'october', 'US')).toEqual([]);
    expect(dates('2027-01-01', 'newYear', 'US')).toContain('2027-01-01..2027-01-01');
  });

  it('says what is close, then what it is, then nothing', () => {
    const near = (day: string) => {
      const hit = nearOccasion(day, 'EG');
      return hit && `${hit.occasion.id} ${hit.days}`;
    };
    expect(near('2027-01-31')).toBeNull();
    expect(near('2027-02-01')).toBe('ramadan 7');
    expect(near('2027-02-10')).toBe('ramadan 0');
    // Ramadan is greeted at its start, not for a month.
    expect(near('2027-02-11')).toBeNull();
    expect(near('2027-03-04')).toBe('fitr 5');
    expect(near('2027-03-11')).toBe('fitr 0');
    expect(near('2026-12-31')).toBe('newYear 1');
    expect(near('2027-01-01')).toBe('newYear 0');
    expect(near('2027-01-02')).toBe('copticChristmas 5');
  });

  it('tells Ramadan from the days around it', () => {
    expect(['2027-02-07', '2027-02-08', '2027-03-08', '2027-03-09'].map(isRamadan)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('finds the last one and the one a year before', () => {
    const { last: _, ...whole } = lastPeriod('ramadan', '2027-01-05')!;
    expect(whole).toEqual({
      from: '2026-02-18',
      to: '2026-03-19',
      before: { from: '2025-03-01', to: '2025-03-29' },
    });
  });

  it('compares a Ramadan that has not ended with as many days of the last one', () => {
    const { last: _, ...part } = lastPeriod('ramadan', '2027-02-17')!;
    expect(part).toEqual({
      from: '2027-02-08',
      to: '2027-02-17',
      before: { from: '2026-02-18', to: '2026-02-27' },
    });
  });

  it('takes the latest Eid, and compares it with the same Eid', () => {
    expect(lastPeriod('feast', '2027-04-01')!.last.id).toBe('fitr');
    const adha = lastPeriod('feast', '2027-06-01')!;
    expect([adha.last.id, adha.before?.from]).toEqual(['adha', '2026-05-27']);
  });

  it('lists the latest first, without repeating any', () => {
    const years = (day: string) => begunPeriods('ramadan', day).map((o) => o.from.slice(0, 4));
    expect(years('2027-01-05')).toEqual(['2026', '2025']);
    expect(years('2027-02-20')).toEqual(['2027', '2026', '2025']);
  });
});

describe('something due around a feast', () => {
  const at = (dueDate: string) => dueAroundFeast([{ dueDate }], '2027-02-25', 'EG');

  it('is what falls just before it, in it, or soon after', () => {
    expect(at('2027-03-11')?.feast.id).toBe('fitr');
    expect(at('2027-03-02')?.due.dueDate).toBe('2027-03-02');
    expect(at('2027-03-25')?.feast.from).toBe('2027-03-09');
    expect(at('2027-03-01')).toBeNull();
    expect(at('2027-03-26')).toBeNull();
    expect(at('2027-02-20')).toBeNull();
  });

  it('is the earliest when there are several', () => {
    const dues = [{ dueDate: '2027-03-20' }, { dueDate: '2027-03-10' }, {}];
    expect(dueAroundFeast(dues, '2027-02-25', 'EG')?.due.dueDate).toBe('2027-03-10');
  });
});
