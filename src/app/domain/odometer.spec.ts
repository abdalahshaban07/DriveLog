import { describe, expect, it } from 'vitest';
import { odometerInputValue, resolveOdometer, roundOdometerKm } from './odometer';

describe('odometer', () => {
  it('rounds float artifacts to integer km', () => {
    expect(roundOdometerKm(333703.100000003)).toBe(333703);
    expect(roundOdometerKm(10.4)).toBe(10);
    expect(roundOdometerKm(10.5)).toBe(11);
  });

  it('formats input priming without decimals', () => {
    expect(odometerInputValue(333703.100000003)).toBe('333703');
    expect(odometerInputValue(undefined)).toBe('');
    expect(odometerInputValue(Number.NaN)).toBe('');
  });
});

describe('resolveOdometer', () => {
  const base = {
    initialOdometer: 10_000,
    currentOdometer: 12_000,
    odometerSource: undefined,
    odometerSetAt: undefined,
  };

  it('takes the highest reading from the records', () => {
    expect(
      resolveOdometer(base, [
        { odometer: 11_500, updatedAt: '2026-11-01T10:00:00.000Z' },
        { odometer: 11_900, updatedAt: '2026-11-05T10:00:00.000Z' },
      ]),
    ).toEqual({ km: 11_900, source: 'records' });
  });

  it('keeps a manual correction the records have not caught up with', () => {
    expect(
      resolveOdometer(
        { ...base, odometerSource: 'manual', odometerSetAt: '2026-11-06T10:00:00.000Z' },
        [{ odometer: 11_900, updatedAt: '2026-11-05T10:00:00.000Z' }],
      ),
    ).toEqual({ km: 12_000, source: 'manual', setAt: '2026-11-06T10:00:00.000Z' });
  });

  it('hands back to the records once a newer reading passes the correction', () => {
    expect(
      resolveOdometer(
        { ...base, odometerSource: 'manual', odometerSetAt: '2026-11-06T10:00:00.000Z' },
        [{ odometer: 12_140, updatedAt: '2026-11-08T10:00:00.000Z' }],
      ),
    ).toEqual({ km: 12_140, source: 'records' });
  });

  it('ignores a newer record that reads below the corrected value', () => {
    expect(
      resolveOdometer(
        { ...base, odometerSource: 'manual', odometerSetAt: '2026-11-06T10:00:00.000Z' },
        [{ odometer: 11_950, updatedAt: '2026-11-08T10:00:00.000Z' }],
      ),
    ).toEqual({ km: 12_000, source: 'manual', setAt: '2026-11-06T10:00:00.000Z' });
  });
});
