import { afterEach, describe, expect, it } from 'vitest';
import { greetBridge, isNative } from './platform';

const g = globalThis as { Capacitor?: unknown; androidBridge?: unknown };

describe('greetBridge', () => {
  afterEach(() => {
    delete g.androidBridge;
  });

  it('does nothing in a browser', () => {
    expect(() => greetBridge()).not.toThrow();
  });

  it('sends one message that calls no plugin', () => {
    const sent: string[] = [];
    g.androidBridge = { postMessage: (message: string) => sent.push(message) };
    greetBridge();
    expect(sent.map((message) => JSON.parse(message))).toEqual([{ type: 'hello' }]);
  });
});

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
