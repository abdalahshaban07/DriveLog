import { describe, expect, it, vi } from 'vitest';
import { readDataFile, type DataStore } from './data-files';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 27);
const file = (updated: string) => ({ updated, fuel: [[1, 2, 'x', 'y']], charge: [[1, 2]] });

function memory(saved: { data: unknown; checkedAt: number } | null = null) {
  let row = saved;
  const store: DataStore = {
    read: async () => row,
    write: vi.fn(async (_name, data, checkedAt) => void (row = { data, checkedAt })),
  };
  return { store, row: () => row };
}

const read = (
  store: DataStore,
  online: unknown,
  opts: { bundled?: unknown; native?: boolean } = {},
) => {
  const fetchJson = vi.fn(async () => online);
  const result = readDataFile(
    'eg-stations.json',
    async () => opts.bundled ?? file('2026-12-01'),
    fetchJson,
    opts.native ?? true,
    store,
    NOW,
  );
  return { result, fetchJson };
};

describe('station list on the phone', () => {
  it('opens with the copy inside the app and keeps a newer one for next time', async () => {
    const { store, row } = memory();
    expect(await read(store, file('2026-12-20')).result).toEqual(file('2026-12-01'));
    await vi.waitFor(() => expect(row()).not.toBeNull());
    expect(await read(store, null).result).toEqual(file('2026-12-20'));
  });

  it('asks at most once a week', async () => {
    const fresh = memory({ data: file('2026-12-20'), checkedAt: NOW - 6 * DAY });
    const a = read(fresh.store, file('2026-12-25'));
    await a.result;
    expect(a.fetchJson).not.toHaveBeenCalled();
    const old = memory({ data: file('2026-12-20'), checkedAt: NOW - 8 * DAY });
    const b = read(old.store, file('2026-12-25'));
    await b.result;
    expect(b.fetchJson).toHaveBeenCalled();
  });

  it('prefers the copy inside the app when an update made it the newest', async () => {
    const { store } = memory({ data: file('2026-11-01'), checkedAt: NOW });
    expect(await read(store, null).result).toEqual(file('2026-12-01'));
  });

  it('never replaces a good list with a broken one, or with nothing', async () => {
    for (const bad of [null, { updated: '2026-12-25', fuel: [], charge: [] }, { fuel: [[1]] }]) {
      const { store } = memory();
      const { result, fetchJson } = read(store, bad);
      await result;
      await vi.waitFor(() => expect(fetchJson).toHaveBeenCalledTimes(2));
      expect(store.write).not.toHaveBeenCalled();
    }
  });

  it('is only the website file on the web', async () => {
    const { store } = memory({ data: file('2027-01-01'), checkedAt: 0 });
    const { result, fetchJson } = read(store, file('2027-01-01'), { native: false });
    expect(await result).toEqual(file('2026-12-01'));
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
