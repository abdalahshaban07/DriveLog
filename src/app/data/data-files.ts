import { isNative } from '../core/platform';

/** Station and area lists. The website serves the newest ones; the phone app carries a copy. */
export type DataFile = 'eg-stations.json' | 'eg-areas.json';

type Dated = { updated?: unknown };
type FetchJson = (url: string) => Promise<unknown | null>;

const CACHE = 'drivelog-data-v1';
const CHECK_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
const ONLINE = [
  'https://cdn.jsdelivr.net/gh/abdalahshaban07/DriveLog@main/public/data/',
  'https://raw.githubusercontent.com/abdalahshaban07/DriveLog/main/public/data/',
] as const;

export interface DataStore {
  read(name: DataFile): Promise<{ data: unknown; checkedAt: number } | null>;
  write(name: DataFile, data: unknown, checkedAt: number): Promise<void>;
}

/**
 * The newest copy on the phone, at once and also offline. A newer one online is
 * fetched in the background at most weekly, for the next time the app opens.
 */
export async function readDataFile(
  name: DataFile,
  bundled: () => Promise<unknown | null>,
  fetchJson: FetchJson,
  native = isNative(),
  store: DataStore = cacheStore,
  now = Date.now(),
): Promise<unknown | null> {
  if (!native) {
    return bundled();
  }
  const [mine, saved] = await Promise.all([bundled(), store.read(name).catch(() => null)]);
  const best = saved && dateOf(saved.data) > dateOf(mine) ? saved.data : mine;
  if (!saved || now - saved.checkedAt > CHECK_EVERY_MS) {
    void refresh(name, best, fetchJson, store, now).catch(() => undefined);
  }
  return best;
}

export async function refresh(
  name: DataFile,
  best: unknown,
  fetchJson: FetchJson,
  store: DataStore,
  now: number,
): Promise<void> {
  for (const base of ONLINE) {
    const fresh = await fetchJson(base + name);
    if (looksRight(name, fresh)) {
      await store.write(name, dateOf(fresh) > dateOf(best) ? fresh : best, now);
      return;
    }
  }
}

function dateOf(file: unknown): string {
  const updated = (file as Dated | null)?.updated;
  return typeof updated === 'string' ? updated : '';
}

/** Half a file or an error page must never replace a good list. */
function looksRight(name: DataFile, file: unknown): boolean {
  const o = file as { fuel?: unknown; charge?: unknown; areas?: unknown } | null;
  const lists = name === 'eg-areas.json' ? [o?.areas] : [o?.fuel, o?.charge];
  return /^\d{4}-\d{2}-\d{2}/.test(dateOf(file)) && lists.every((l) => Array.isArray(l) && l.length > 0);
}

const cacheStore: DataStore = {
  async read(name) {
    const res = await (await caches.open(CACHE)).match(`/${name}`);
    return res ? { data: await res.json(), checkedAt: Number(res.headers.get('x-checked')) } : null;
  },
  async write(name, data, checkedAt) {
    await (
      await caches.open(CACHE)
    ).put(
      `/${name}`,
      new Response(JSON.stringify(data), {
        headers: { 'content-type': 'application/json', 'x-checked': String(checkedAt) },
      }),
    );
  },
};
