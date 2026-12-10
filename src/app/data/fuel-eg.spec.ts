import { describe, expect, it } from 'vitest';
import { parseEgyptFuelFile } from './remote';

const NOW = Date.parse('2026-12-10T12:00:00Z');

function mirror(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    countryCode: 'EG',
    currency: 'EGP',
    gasoline80: 22.75,
    gasoline92: 24.5,
    gasoline95: 26.5,
    diesel: 22.5,
    solar: 22.5,
    effectiveDate: '2026-12-10',
    fetchedAt: '2026-12-10T10:00:00Z',
    ...overrides,
  };
}

describe('parseEgyptFuelFile', () => {
  it('maps the repo mirror onto the Egypt board the price card reads', () => {
    const board = parseEgyptFuelFile(mirror(), NOW);
    expect(board).toEqual({
      countryCode: 'EG',
      countryName: 'Egypt',
      currency: 'EGP',
      solar: 22.5,
      diesel: null,
      gasoline92: 24.5,
      gasoline95: 26.5,
      gasoline: 24.5,
    });
  });

  it('falls back to diesel when the mirror has no solar figure', () => {
    const board = parseEgyptFuelFile(mirror({ solar: null }), NOW);
    expect(board?.solar).toBe(22.5);
  });

  it('ignores a mirror older than seven days', () => {
    const stale = mirror({ fetchedAt: '2026-12-02T00:00:00Z' });
    expect(parseEgyptFuelFile(stale, NOW)).toBeNull();
  });

  it('rejects a mirror that is not Egypt', () => {
    expect(parseEgyptFuelFile(mirror({ countryCode: 'SA' }), NOW)).toBeNull();
  });

  it('rejects missing, zero and non-numeric prices', () => {
    expect(parseEgyptFuelFile(mirror({ gasoline92: null }), NOW)).toBeNull();
    expect(parseEgyptFuelFile(mirror({ gasoline95: 0 }), NOW)).toBeNull();
    expect(parseEgyptFuelFile(mirror({ solar: 'n/a', diesel: 'n/a' }), NOW)).toBeNull();
  });

  it('rejects payloads without a usable fetchedAt', () => {
    expect(parseEgyptFuelFile(mirror({ fetchedAt: undefined }), NOW)).toBeNull();
    expect(parseEgyptFuelFile(mirror({ fetchedAt: 'yesterday' }), NOW)).toBeNull();
    expect(parseEgyptFuelFile(null, NOW)).toBeNull();
  });
});
