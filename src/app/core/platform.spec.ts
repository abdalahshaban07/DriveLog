import { afterEach, describe, expect, it } from 'vitest';
import { isNative } from './platform';

const g = globalThis as { Capacitor?: unknown };

describe('isNative', () => {
  afterEach(() => {
    delete g.Capacitor;
  });

  it('is false in a browser', () => {
    expect(isNative()).toBe(false);
  });

  it('is false when Capacitor is loaded on the web', () => {
    g.Capacitor = { isNativePlatform: () => false };
    expect(isNative()).toBe(false);
  });

  it('is true inside the app', () => {
    g.Capacitor = { isNativePlatform: () => true };
    expect(isNative()).toBe(true);
  });
});
