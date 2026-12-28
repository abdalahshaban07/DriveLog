import { registerPlugin } from '@capacitor/core';
import type { RecordStore, StoreOp } from './record-store';

/** One change as RecordsPlugin.java reads it. */
export type NativeOp =
  | { kind: 'put'; store: string; id: string; json: string; at: string }
  | { kind: 'delete'; store: string; id: string }
  | { kind: 'clear'; store: string };

/** android/app/src/main/java/.../RecordsPlugin.java */
export interface RecordsPlugin {
  getAll(options: { store: string }): Promise<{ rows: string[] }>;
  write(options: { ops: NativeOp[] }): Promise<void>;
  reset(): Promise<void>;
}

/**
 * The phone store: one SQLite table of (store, id, json, updated_at). The app reads
 * every record into memory at start and never queries by field, so columns per field
 * would only add a migration for every new field.
 */
export class SqliteStore implements RecordStore {
  constructor(private readonly plugin: RecordsPlugin) {}

  async getAll<T>(store: string): Promise<T[]> {
    const { rows } = await this.plugin.getAll({ store });
    return rows.map((row) => JSON.parse(row) as T);
  }

  async write(ops: readonly StoreOp[]): Promise<void> {
    if (!ops.length) {
      return;
    }
    const at = new Date().toISOString();
    await this.plugin.write({ ops: ops.map((op) => toNative(op, at)) });
  }

  reset(): Promise<void> {
    return this.plugin.reset();
  }
}

function toNative(op: StoreOp, at: string): NativeOp {
  if (op.kind === 'delete') {
    return { kind: 'delete', store: op.store, id: op.key };
  }
  if (op.kind === 'clear') {
    return op;
  }
  const value = op.value as { id?: unknown; updatedAt?: unknown };
  if (typeof value.id !== 'string' || !value.id) {
    throw new Error(`record without an id in ${op.store}`);
  }
  return {
    kind: 'put',
    store: op.store,
    id: value.id,
    json: JSON.stringify(value),
    at: typeof value.updatedAt === 'string' ? value.updatedAt : at,
  };
}

export function sqliteStore(): SqliteStore {
  return new SqliteStore(registerPlugin<RecordsPlugin>('Records'));
}
