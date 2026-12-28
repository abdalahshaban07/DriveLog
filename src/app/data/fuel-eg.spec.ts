import { describe, expect, it } from 'vitest';
import { readEgyptFuelFile } from './remote';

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

const boardOf = (raw: unknown, now: number) => readEgyptFuelFile(raw, now)?.board ?? null;

describe('readEgyptFuelFile', () => {
  it('maps the repo mirror onto the Egypt board the price card reads', () => {
    const board = boardOf(mirror(), NOW);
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
    const board = boardOf(mirror({ solar: null }), NOW);
    expect(board?.solar).toBe(22.5);
  });

  it('ignores a mirror older than seven days', () => {
    const stale = mirror({ fetchedAt: '2026-12-02T00:00:00Z' });
    expect(boardOf(stale, NOW)).toBeNull();
  });

  it('rejects a mirror that is not Egypt', () => {
    expect(boardOf(mirror({ countryCode: 'SA' }), NOW)).toBeNull();
  });

  it('rejects missing, zero and non-numeric prices', () => {
    expect(boardOf(mirror({ gasoline92: null }), NOW)).toBeNull();
    expect(boardOf(mirror({ gasoline95: 0 }), NOW)).toBeNull();
    expect(boardOf(mirror({ solar: 'n/a', diesel: 'n/a' }), NOW)).toBeNull();
  });

  it('rejects payloads without a usable fetchedAt', () => {
    expect(boardOf(mirror({ fetchedAt: undefined }), NOW)).toBeNull();
    expect(boardOf(mirror({ fetchedAt: 'yesterday' }), NOW)).toBeNull();
    expect(boardOf(null, NOW)).toBeNull();
  });
});
