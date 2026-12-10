import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_RATE_HOUR,
  canRemoteAssistantCall,
  recordRemoteAssistantCall,
} from './assistant-rate-limit';

function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  } as Storage;
}

describe('assistant-rate-limit', () => {
  it('caps the device at the hourly limit', () => {
    const storage = fakeStorage();
    for (let i = 0; i < ASSISTANT_RATE_HOUR; i++) {
      expect(canRemoteAssistantCall(storage)).toBe(true);
      recordRemoteAssistantCall(storage);
    }
    expect(canRemoteAssistantCall(storage)).toBe(false);
  });

  it('caps private mode too, where there is no storage to count in', () => {
    for (let i = 0; i < ASSISTANT_RATE_HOUR; i++) {
      expect(canRemoteAssistantCall(null)).toBe(true);
      recordRemoteAssistantCall(null);
    }
    expect(canRemoteAssistantCall(null)).toBe(false);
  });
});
