import { describe, expect, it, vi } from 'vitest';
import type { BackupFile, Settings } from '../domain/models';
import { Db } from './db';
import { normalizeSettings } from './db-normalize';

/** Runs the real import against a device with no rows, and returns the settings it stores. */
async function settingsAfter(
  how: 'importReplace' | 'importMerge',
  device: Partial<Settings>,
  backup: Partial<Settings>,
): Promise<Settings> {
  const replaceAll = vi.fn();
  const own: Record<string, unknown> = {
    replaceAll,
    _settings: () => normalizeSettings(device),
    _car: () => null,
  };
  const db = new Proxy(own, { get: (target, key) => target[key as string] ?? (() => []) });
  const file = {
    settings: normalizeSettings(backup),
    cars: [],
    fillUps: [],
    maintenance: [],
  } as unknown as BackupFile;
  await Db.prototype[how].call(db as unknown as Db, file);
  return replaceAll.mock.calls[0]![0].settings;
}

describe.each(['importReplace', 'importMerge'] as const)('%s and AI consent', (how) => {
  it('does not turn AI on from a backup made while it was on', async () => {
    const after = await settingsAfter(how, {}, { assistantOptIn: true, currency: 'USD' });
    expect(after.assistantOptIn).toBeUndefined();
    expect(after.currency).toBe('USD');
  });

  it('does not turn AI off from an older backup', async () => {
    const after = await settingsAfter(how, { assistantOptIn: true }, {});
    expect(after.assistantOptIn).toBe(true);
  });
});
