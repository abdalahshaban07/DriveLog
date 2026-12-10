import { effect, Injectable, signal } from '@angular/core';

export function clearFormDrafts(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith('drivelog:draft:v1:')) localStorage.removeItem(key);
  }
}

export type DraftFields = Record<string, string | null>;
@Injectable({ providedIn: 'root' })
export class FormDrafts {
  private readonly prefix = 'drivelog:draft:v1:';
  readonly failed = signal(false);
  read(key: string): DraftFields | null {
    try {
      const raw = JSON.parse(localStorage.getItem(this.prefix + key) ?? 'null');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      if (!Object.values(raw).every((value) => value === null || typeof value === 'string'))
        return null;
      return raw;
    } catch {
      this.failed.set(true);
      return null;
    }
  }
  readBaseline(key: string): DraftFields | null {
    try {
      const raw = JSON.parse(localStorage.getItem(this.prefix + key + ':baseline') ?? 'null');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      if (!Object.values(raw).every((value) => value === null || typeof value === 'string')) return null;
      return raw;
    } catch {
      this.failed.set(true);
      return null;
    }
  }
  writeBaseline(key: string, value: DraftFields): void {
    try {
      localStorage.setItem(this.prefix + key + ':baseline', JSON.stringify(value));
    } catch {
      this.failed.set(true);
    }
  }
  write(key: string, value: DraftFields): void {
    try {
      localStorage.setItem(this.prefix + key, JSON.stringify(value));
    } catch {
      this.failed.set(true);
    }
  }
  remove(key: string): void {
    try {
      localStorage.removeItem(this.prefix + key);
      localStorage.removeItem(this.prefix + key + ':baseline');
    } catch {
      this.failed.set(true);
    }
  }
}

/** Context-scoped draft, separate from the ledger. Call from an injection context. */
export function bindFormDraft(
  store: FormDrafts,
  key: string,
  fields: Record<string, { (): string | null; set(value: any): void }>,
  options: { userChangesOnly?: boolean } = {},
) {
  const capture = (): DraftFields =>
    Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value()]));
  const savedBaseline = store.readBaseline(key);
  let baseline = savedBaseline ?? capture();
  let baselineStored = savedBaseline != null;
  const restored = signal(false);
  const candidate = store.read(key);
  if (candidate) {
    for (const [name, value] of Object.entries(candidate)) fields[name]?.set(value);
    restored.set(true);
  }
  const enabled = signal(true);
  const userChanged = new Set<string>();
  const watcher = options.userChangesOnly
    ? null
    : effect(() => {
        if (!enabled()) return;
        const value = capture();
        if (JSON.stringify(value) !== JSON.stringify(baseline)) store.write(key, value);
        else store.remove(key);
      });
  return {
    restored,
    stop() {
      watcher?.destroy();
    },
    markChanged(...names: string[]) {
      if (!enabled()) return;
      for (const name of names) userChanged.add(name);
      setTimeout(() => {
        if (!enabled()) return;
        if (!baselineStored) {
          store.writeBaseline(key, baseline);
          baselineStored = true;
        }
        const value = capture();
        if (JSON.stringify(value) !== JSON.stringify(baseline)) store.write(key, value);
        else {
          store.remove(key);
          baselineStored = false;
        }
      }, 0);
    },
    acceptProgrammaticChange(name: string) {
      if (enabled() && !userChanged.has(name)) {
        baseline[name] = fields[name]?.() ?? null;
        if (baselineStored) store.writeBaseline(key, baseline);
      }
    },
    clear() {
      enabled.set(false);
      store.remove(key);
      restored.set(false);
    },
    reset() {
      baseline = capture();
      baselineStored = false;
      enabled.set(true);
      restored.set(false);
      store.remove(key);
    },
  };
}
