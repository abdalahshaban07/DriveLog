import { describe, expect, it } from 'vitest';
import { isAssistantOnline } from './assistant';
import type { Db } from './db';
import { normalizeSettings } from './db-normalize';

const online = (raw: unknown) =>
  isAssistantOnline({ settings: () => normalizeSettings(raw) } as unknown as Db);

describe('AI assistant consent', () => {
  it('is off for a new install', () => {
    expect(online({})).toBe(false);
  });

  it('is off for an existing install, where "on" was only the old default', () => {
    expect(online({ assistantEnabled: true })).toBe(false);
  });

  it('stays on once the user has turned it on', () => {
    expect(online({ assistantOptIn: true })).toBe(true);
  });
});
