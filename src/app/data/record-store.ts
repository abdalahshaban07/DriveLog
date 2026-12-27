import { InjectionToken } from '@angular/core';
import { isNative } from '../core/platform';
import { IndexedDbStore } from './indexeddb-store';

/** One change to one record, or an emptied store. */
export type StoreOp =
  | { kind: 'put'; store: string; value: unknown }
  | { kind: 'delete'; store: string; key: string }
  | { kind: 'clear'; store: string };

/**
 * Where records live. The browser keeps them in IndexedDB; the phone app keeps
 * them in SQLite, which the system never clears to free space.
 */
export interface RecordStore {
  getAll<T>(store: string): Promise<T[]>;
  /** Applied in order and in one transaction: all of it is saved, or none of it. */
  write(ops: readonly StoreOp[]): Promise<void>;
  /** Phone only: puts records that cannot be opened aside and starts empty. */
  reset?(): Promise<void>;
}

export const RECORD_STORE = new InjectionToken<RecordStore>('RECORD_STORE', {
  providedIn: 'root',
  factory: () =>
    isNative()
      ? lazyStore(() => import('./sqlite-store').then((m) => m.sqliteStore()))
      : new IndexedDbStore(),
});

/** Loads the native store on first use, so the web build never downloads it. */
export function lazyStore(load: () => Promise<RecordStore>): RecordStore {
  let loaded: Promise<RecordStore> | null = null;
  const get = () => (loaded ??= load());
  return {
    getAll: async <T>(store: string) => (await get()).getAll<T>(store),
    write: async (ops) => (await get()).write(ops),
    reset: async () => (await get()).reset?.(),
  };
}
