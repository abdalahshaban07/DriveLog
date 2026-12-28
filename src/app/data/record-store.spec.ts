import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbStore } from './indexeddb-store';
import { lazyStore, type RecordStore } from './record-store';
import { SqliteStore, type NativeOp, type RecordsPlugin } from './sqlite-store';

/**
 * Stands in for RecordsPlugin.java with the same rules: rows sorted by id, and a
 * write that applies fully or not at all. The Java itself is tested on the
 * emulator, in native/e2e/02-storage.spec.ts.
 */
function fakePlugin(): RecordsPlugin {
  let table = new Map<string, string>();
  const key = (store: string, id: string) => `${store}\u0000${id}`;
  return {
    getAll: ({ store }) =>
      Promise.resolve({
        rows: [...table.entries()]
          .filter(([k]) => k.startsWith(`${store}\u0000`))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([, json]) => json),
      }),
    write: async ({ ops }: { ops: NativeOp[] }) => {
      const next = new Map(table);
      for (const op of ops) {
        if (op.kind === 'put') {
          next.set(key(op.store, op.id), op.json);
        } else if (op.kind === 'delete') {
          next.delete(key(op.store, op.id));
        } else {
          for (const k of [...next.keys()]) {
            if (k.startsWith(`${op.store}\u0000`)) next.delete(k);
          }
        }
      }
      table = next;
    },
    reset: async () => {
      table = new Map();
    },
  };
}

const stores: Record<string, () => RecordStore> = {
  'IndexedDB (web)': () => new IndexedDbStore(),
  'SQLite (phone)': () => new SqliteStore(fakePlugin()),
};

describe.each(Object.entries(stores))('%s', (_name, make) => {
  let store: RecordStore;

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    store = make();
  });

  it('returns what was saved, sorted by id', async () => {
    await store.write([
      { kind: 'put', store: 'fillUps', value: { id: 'b', liters: 30 } },
      { kind: 'put', store: 'fillUps', value: { id: 'a', note: "it's 'quoted' $1 ٣٠ لتر" } },
      { kind: 'put', store: 'maintenance', value: { id: 'x' } },
    ]);
    expect(await store.getAll('fillUps')).toEqual([
      { id: 'a', note: "it's 'quoted' $1 ٣٠ لتر" },
      { id: 'b', liters: 30 },
    ]);
  });

  it('replaces a record with the same id and deletes by id', async () => {
    await store.write([{ kind: 'put', store: 'car', value: { id: 'c', km: 1 } }]);
    await store.write([{ kind: 'put', store: 'car', value: { id: 'c', km: 2 } }]);
    expect(await store.getAll('car')).toEqual([{ id: 'c', km: 2 }]);
    await store.write([{ kind: 'delete', store: 'car', key: 'c' }]);
    expect(await store.getAll('car')).toEqual([]);
  });

  it('applies changes in order, so a restore clears before it fills', async () => {
    await store.write([{ kind: 'put', store: 'parts', value: { id: 'old' } }]);
    await store.write([
      { kind: 'clear', store: 'parts' },
      { kind: 'put', store: 'parts', value: { id: 'new' } },
    ]);
    expect(await store.getAll('parts')).toEqual([{ id: 'new' }]);
  });

  it('saves nothing when one change in the middle cannot be saved', async () => {
    await store.write([{ kind: 'put', store: 'fillUps', value: { id: 'kept' } }]);
    await expect(
      store.write([
        { kind: 'clear', store: 'fillUps' },
        { kind: 'put', store: 'fillUps', value: { id: 'first' } },
        { kind: 'put', store: 'maintenance', value: { note: 'no id' } },
      ]),
    ).rejects.toThrow();
    expect(await store.getAll('fillUps')).toEqual([{ id: 'kept' }]);
    expect(await store.getAll('maintenance')).toEqual([]);
  });

  it('accepts an empty write', async () => {
    await expect(store.write([])).resolves.toBeUndefined();
  });
});

it('SQLite (phone) starts empty after the unreadable records are set aside', async () => {
  const store = new SqliteStore(fakePlugin());
  await store.write([{ kind: 'put', store: 'car', value: { id: 'c' } }]);
  await store.reset();
  expect(await store.getAll('car')).toEqual([]);
});

describe('lazyStore', () => {
  it('loads once, on first use', async () => {
    const load = vi.fn(async () => new SqliteStore(fakePlugin()));
    const store = lazyStore(load);
    expect(load).not.toHaveBeenCalled();
    await Promise.all([store.getAll('car'), store.write([])]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
