import { describe, expect, it } from 'vitest';
import { PART_INTERVALS, suggestNextDue } from './part-intervals';

describe('part interval suggestions', () => {
  it('covers oil, filters, battery, tires, belts and brake pads', () => {
    for (const id of [
      'sys-engine-oil',
      'sys-oil-filter',
      'sys-air-filter',
      'sys-cabin-filter',
      'sys-battery',
      'sys-tires',
      'sys-serpentine-belt',
      'sys-timing-belt',
      'sys-brake-pads',
    ]) {
      expect(PART_INTERVALS[id], id).toBeDefined();
    }
  });

  it('suggests km and date from the odometer and today', () => {
    const s = suggestNextDue('sys-engine-oil', 45_000, '2026-11-29');
    expect(s).toEqual({ dueKm: 50_000, dueDate: '2027-05-29' });
  });

  it('suggests a date only for parts without a km interval', () => {
    const s = suggestNextDue('sys-battery', 45_000, '2026-11-29');
    expect(s?.dueKm).toBeUndefined();
    expect(s?.dueDate).toBe('2028-11-29');
  });

  it('keeps the calendar day across year ends and short months', () => {
    expect(suggestNextDue('sys-cabin-filter', 0, '2026-12-15')?.dueDate).toBe('2027-12-15');
    // Jan 31 + 6 months lands on Jul 31, not an invalid date.
    expect(suggestNextDue('sys-engine-oil', 0, '2026-01-31')?.dueDate).toBe('2026-07-31');
  });

  it('suggests nothing for custom or unknown parts', () => {
    expect(suggestNextDue('custom-xyz', 45_000)).toBeNull();
    expect(suggestNextDue('', 45_000)).toBeNull();
  });
});
