import { describe, expect, it } from 'vitest';
import { buildSampleDataset, SAMPLE_CAR_ID } from './sample-data';
import { latestEconomy } from './economy';

describe('buildSampleDataset', () => {
  it('prefixes all ids with sample-', () => {
    const { car, fillUps, maintenance } = buildSampleDataset(new Date('2026-09-01'));
    expect(car.id).toBe(SAMPLE_CAR_ID);
    expect(fillUps.every((f) => f.id.startsWith('sample-'))).toBe(true);
    expect(maintenance.every((m) => m.id.startsWith('sample-'))).toBe(true);
  });

  it('includes health part links and budget fields', () => {
    const { car, maintenance, partOverrides } = buildSampleDataset(new Date('2026-09-01'));
    expect(car.maintenanceBudgetMonthly).toBeGreaterThan(0);
    expect(maintenance.every((m) => !!m.partDefinitionId)).toBe(true);
    expect(partOverrides.length).toBeGreaterThan(0);
  });

  it.each(['2026-12-01', '2026-12-23', '2027-03-31'])('never logs the future on %s', (today) => {
    const { fillUps, maintenance } = buildSampleDataset(new Date(`${today}T12:00:00`));
    const rows = [...fillUps, ...maintenance].sort(
      (a, b) => a.date.localeCompare(b.date) || a.odometer - b.odometer,
    );
    expect(rows.every((row) => row.date <= today)).toBe(true);
    // Newer rows must never show a lower odometer than older ones.
    const km = rows.map((row) => row.odometer);
    expect(km).toEqual([...km].sort((a, b) => a - b));
  });
});
