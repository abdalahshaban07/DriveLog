import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countryFuelPrices } from './remote';

const HOUR = 60 * 60 * 1000;
const file = (gasoline92: number) => ({
  countryCode: 'EG',
  currency: 'EGP',
  fetchedAt: new Date().toISOString(),
  gasoline92,
  gasoline95: 22.25,
  solar: 17.5,
});

describe('countryFuelPrices', () => {
  const online = vi.fn<() => Promise<unknown>>();

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: new Date('2026-09-11T10:00:00Z') });
    online.mockReset();
    vi.stubGlobal('fetch', async () => ({ ok: true, json: online }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks once, then answers from the phone for a few hours', async () => {
    online.mockImplementation(async () => file(20.75));
    expect((await countryFuelPrices('EG'))?.gasoline92).toBe(20.75);
    const asked = online.mock.calls.length;
    vi.setSystemTime(Date.now() + 2 * HOUR);
    expect((await countryFuelPrices('EG'))?.gasoline92).toBe(20.75);
    expect(online.mock.calls.length).toBe(asked);
  });

  it('takes a new price once the old one has aged', async () => {
    online.mockImplementation(async () => file(20.75));
    await countryFuelPrices('EG');
    vi.setSystemTime(Date.now() + 7 * HOUR);
    online.mockImplementation(async () => file(23));
    expect((await countryFuelPrices('EG'))?.gasoline92).toBe(23);
  });

  it('shows the last price when the network does not answer, for a week at most', async () => {
    online.mockImplementation(async () => file(20.75));
    await countryFuelPrices('EG');
    online.mockImplementation(() => new Promise(() => undefined));
    vi.setSystemTime(Date.now() + 24 * HOUR);
    const late = countryFuelPrices('EG');
    await vi.advanceTimersByTimeAsync(2000);
    expect((await late)?.gasoline92).toBe(20.75);

    online.mockImplementation(async () => null);
    vi.setSystemTime(Date.now() + 8 * 24 * HOUR);
    expect(await countryFuelPrices('EG')).toBeNull();
  });
});
