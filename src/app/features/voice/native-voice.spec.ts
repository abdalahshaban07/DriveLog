import { describe, expect, it, vi } from 'vitest';
import type { VoicePlugin } from '../../core/voice';
import { NativeVoice, phoneCanListen } from './native-voice';

function phone() {
  const listeners: Record<string, ((data: never) => void)[]> = { heard: [], ended: [] };
  const plugin = {
    available: vi.fn(async () => ({ available: true })),
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    addListener: vi.fn(async (event: string, listener: (data: never) => void) => {
      listeners[event]!.push(listener);
      return {
        remove: async () => {
          listeners[event] = listeners[event]!.filter((l) => l !== listener);
        },
      };
    }),
  };
  const say = (event: string, data: object) =>
    [...listeners[event]!].forEach((l) => l(data as never));
  return { plugin, load: async () => plugin as unknown as VoicePlugin, say, listeners };
}

function recognition(load: () => Promise<VoicePlugin>) {
  const rec = new NativeVoice(load);
  const log: string[] = [];
  rec.onresult = (e) => log.push(`${e.results[0]!.isFinal ? 'final' : 'live'}:${e.results[0]![0].transcript}`);
  rec.onerror = (e) => log.push(`error:${e.error}`);
  rec.onend = () => log.push('end');
  return { rec, log };
}

describe('voice on the phone', () => {
  it('shows words as they come, then the sentence, then ends', async () => {
    const p = phone();
    const { rec, log } = recognition(p.load);
    rec.lang = 'ar-EG';
    rec.start();
    await vi.waitFor(() => expect(p.plugin.start).toHaveBeenCalledWith({ language: 'ar-EG' }));
    p.say('heard', { text: 'تلاتين', last: false });
    p.say('heard', { text: 'تلاتين لتر', last: true });
    p.say('ended', {});
    expect(log).toEqual(['live:تلاتين', 'final:تلاتين لتر', 'end']);
    expect(p.listeners['heard']).toHaveLength(0);
  });

  it('always ends, also when the phone gives an error or never starts', async () => {
    const p = phone();
    const a = recognition(p.load);
    a.rec.start();
    await vi.waitFor(() => expect(p.plugin.start).toHaveBeenCalled());
    p.say('ended', { error: 'no-speech' });
    expect(a.log).toEqual(['error:no-speech', 'end']);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    p.plugin.start.mockRejectedValueOnce(new Error('no'));
    const b = recognition(p.load);
    b.rec.start();
    await vi.waitFor(() => expect(b.log).toEqual(['error:failed', 'end']));
  });

  it('is silent after a cancel, also one that comes before it started', async () => {
    const p = phone();
    const { rec, log } = recognition(p.load);
    rec.start();
    rec.abort();
    await vi.waitFor(() => expect(p.plugin.cancel).toHaveBeenCalled());
    await vi.waitFor(() => expect(p.listeners['ended']).toHaveLength(0));
    p.say('heard', { text: 'x', last: true });
    expect(log).toEqual([]);
    expect(p.plugin.start).not.toHaveBeenCalled();
  });

  it('knows a phone without a speech service', async () => {
    const p = phone();
    expect(await phoneCanListen(p.load)).toBe(true);
    p.plugin.available.mockResolvedValueOnce({ available: false });
    expect(await phoneCanListen(p.load)).toBe(false);
    expect(await phoneCanListen(() => Promise.reject(new Error('no plugin')))).toBe(false);
  });
});
