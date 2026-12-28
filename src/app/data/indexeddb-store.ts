import { BACKUP_STATE_STORE, DB_NAME, DB_VERSION, SCHEMA_STORES } from '../core/config';
import type { RecordStore, StoreOp } from './record-store';

/** The web store. One object store per record kind, keyed by id. */
export class IndexedDbStore implements RecordStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  async getAll<T>(store: string): Promise<T[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  }

  async write(ops: readonly StoreOp[]): Promise<void> {
    if (!ops.length) {
      return;
    }
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([...new Set(ops.map((op) => op.store))], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
      try {
        for (const op of ops) {
          const store = tx.objectStore(op.store);
          if (op.kind === 'put') {
            store.put(op.value);
          } else if (op.kind === 'delete') {
            store.delete(op.key);
          } else {
            store.clear();
          }
        }
      } catch (e) {
        // A value that cannot be stored throws here; the changes before it must not stay.
        tx.abort();
        reject(e);
      }
    });
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const store of SCHEMA_STORES) {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: 'id' });
          }
        }
        // Meta store outside SCHEMA_STORES: import/wipe never clears the folder link.
        if (!db.objectStoreNames.contains(BACKUP_STATE_STORE)) {
          db.createObjectStore(BACKUP_STATE_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab upgrading the schema must not hang on this connection.
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error);
      };
    });
    return this.dbPromise;
  }
}
