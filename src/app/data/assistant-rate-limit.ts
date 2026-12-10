/** Per-install cap so one device cannot sit on the free gateways' per-IP quota. */

export const ASSISTANT_RATE_HOUR = 30;
export const ASSISTANT_RATE_DAY = 120;

const STORAGE_KEY = 'drivelog.assistant.rate.v1';

/** Private mode has no storage; the session still carries the same cap. */
let memoryBucket: RateBucket | null = null;

type RateBucket = {
  hourKey: string;
  hourCount: number;
  dayKey: string;
  dayCount: number;
};

function hourKey(d = new Date()): string {
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}-${d.getUTCHours()}`;
}

function dayKey(d = new Date()): string {
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
}

function readBucket(storage: Storage): RateBucket {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return { hourKey: hourKey(), hourCount: 0, dayKey: dayKey(), dayCount: 0 };
    }
    const o = JSON.parse(raw) as Partial<RateBucket>;
    return {
      hourKey: typeof o.hourKey === 'string' ? o.hourKey : hourKey(),
      hourCount: Number.isFinite(o.hourCount) ? Number(o.hourCount) : 0,
      dayKey: typeof o.dayKey === 'string' ? o.dayKey : dayKey(),
      dayCount: Number.isFinite(o.dayCount) ? Number(o.dayCount) : 0,
    };
  } catch {
    return { hourKey: hourKey(), hourCount: 0, dayKey: dayKey(), dayCount: 0 };
  }
}

function writeBucket(storage: Storage, b: RateBucket): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(b));
  } catch {
    // private mode / quota — ignore
  }
}

function normalize(b: RateBucket, now = new Date()): RateBucket {
  const h = hourKey(now);
  const d = dayKey(now);
  return {
    hourKey: h,
    hourCount: b.hourKey === h ? b.hourCount : 0,
    dayKey: d,
    dayCount: b.dayKey === d ? b.dayCount : 0,
  };
}

function bucketOf(storage: Storage | null): RateBucket {
  if (storage) {
    return readBucket(storage);
  }
  return memoryBucket ?? { hourKey: hourKey(), hourCount: 0, dayKey: dayKey(), dayCount: 0 };
}

function saveBucket(storage: Storage | null, b: RateBucket): void {
  if (storage) {
    writeBucket(storage, b);
    return;
  }
  memoryBucket = b;
}

/** True if another remote call is allowed under device caps. */
export function canRemoteAssistantCall(
  storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null,
  now = new Date(),
): boolean {
  const b = normalize(bucketOf(storage), now);
  return b.hourCount < ASSISTANT_RATE_HOUR && b.dayCount < ASSISTANT_RATE_DAY;
}

/** Record one remote chain after a gateway reply or an HTTP status. */
export function recordRemoteAssistantCall(
  storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null,
  now = new Date(),
): void {
  const b = normalize(bucketOf(storage), now);
  b.hourCount += 1;
  b.dayCount += 1;
  saveBucket(storage, b);
}
