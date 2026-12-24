import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASSISTANT_THINKING_MAX_TOKENS,
  FREE_LLM_GATEWAYS,
  cooldownLeftSec,
  readAssistantRemoteDown,
} from '../domain/free-llm-gateways';
import { ASSISTANT_RATE_DAY, ASSISTANT_RATE_HOUR } from './assistant-rate-limit';
import { fetchChatReply, fetchFreeCoachText, usableCoachText, type ChatMessage } from './assistant';
import type { Db } from './db';

const RATE_KEY = 'drivelog.assistant.rate.v1';

function hourCount(): number {
  const raw = localStorage.getItem(RATE_KEY);
  if (!raw) return 0;
  const o = JSON.parse(raw) as { hourCount?: number };
  return o.hourCount ?? 0;
}

function mockDb(online = true, car: boolean = true): Db {
  return {
    settings: () => ({ assistantOptIn: online, currency: 'EGP' }),
    car: () =>
      car
        ? {
            id: 'c1',
            nickname: 'Test',
            initialOdometer: 0,
            currentOdometer: 12000,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          }
        : null,
    snapshotCurrency: () => 'EGP',
    fillUps: () => [],
    maintenance: () => [],
    breakdowns: () => [],
    otherExpenses: () => [],
    expensePeriods: () => [],
    parts: () => [],
    partOverrides: () => [],
  } as unknown as Db;
}

function okChat(content: string) {
  return {
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  };
}

function httpStatus(status: number, retryAfter?: string) {
  return {
    ok: false,
    status,
    headers: { get: (name: string) => (name === 'Retry-After' ? (retryAfter ?? null) : null) },
    json: async () => ({ error: { message: `HTTP ${status}` } }),
  };
}

describe('fetchChatReply', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('answers a logged catalog part locally and does not call the model', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('مش متسجل'));
    vi.stubGlobal('fetch', fetchMock);
    const db = mockDb(true);
    Object.assign(db, {
      maintenance: () => [
        {
          id: 'm1',
          carId: 'c1',
          type: 'other',
          partDefinitionId: 'sys-spark-plugs',
          recordType: 'service',
          odometer: 32000,
          date: '2026-07-29',
          cost: 1750,
          createdAt: '2026-07-29T00:00:00.000Z',
        },
      ],
    });

    const reply = await fetchChatReply(db, 'أمتي اغير البوجيهات', 'ar', (k) => k);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(reply.source).toBe('local');
    expect(reply.card?.figure).toBe('2026-07-29');
    expect(reply.card?.lines[0]?.value).toContain('32000');
    expect(reply.text).not.toContain('مش متسجل');
  });

  it('answers الصرف from the local month card and does not call the model', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'الصرف', 'ar', (k) => k);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(reply.source).toBe('local');
    expect(reply.card?.kicker).toBe('assistant.card.month');
    expect(reply.remoteFailed).toBeUndefined();
    expect(hourCount()).toBe(0);
  });

  it('answers record-computed questions locally without calling the model', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const q of ['آخر ٣ صيانات', 'كام صرفت على الكاوتش', 'قارن المصروف', 'صرفت كام في مارس']) {
      const reply = await fetchChatReply(mockDb(true), q, 'ar', (k) => k);
      expect(reply.source).toBe('local');
      expect(reply.remoteFailed).toBeUndefined();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(hourCount()).toBe(0);
  });

  it('sends a how-to question online instead of the fuel card', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('ظبط ضغط الكاوتش ومتسيّبش العربية تدور.'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'ازاي احسن الاستهلاك', 'ar', (k) => k);

    expect(fetchMock).toHaveBeenCalled();
    expect(reply).toEqual({
      text: 'ظبط ضغط الكاوتش ومتسيّبش العربية تدور.',
      source: 'remote',
      provider: 'pollinations',
    });
  });

  it('keeps a local tip and flags the call when the how-to request fails', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'ازاي احسن الاستهلاك', 'ar', (k) => k);

    expect(reply.source).toBe('local');
    expect(reply.card).toBeUndefined();
    expect(reply.remoteFailed).toBe(true);
    expect(reply.text).toContain('fuel.tip.tirePressure');
    expect(hourCount()).toBe(0);
  });

  it('uses remote when online and gateway succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('remote-ok'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'How is my fuel?', 'en', (k) => k);

    expect(reply).toMatchObject({ text: 'remote-ok', source: 'remote' });
    expect(fetchMock).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain(FREE_LLM_GATEWAYS[0]!.baseUrl.replace(/\/+$/, ''));
    const body = JSON.parse((init as RequestInit).body as string) as {
      model: string;
      max_tokens: number;
      reasoning_effort?: string;
      chat_template_kwargs?: { reasoning_effort: string };
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe(FREE_LLM_GATEWAYS[0]!.model);
    expect(body.max_tokens).toBe(ASSISTANT_THINKING_MAX_TOKENS);
    expect(body.reasoning_effort).toBe('low');
    expect(body.chat_template_kwargs).toEqual({ reasoning_effort: 'low' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const system = body.messages.find((m) => m.role === 'system');
    expect(system?.content).toContain('Car: Test');
    expect(system?.content).toContain('Fuel this month: 0 EGP');
    expect(system?.content).toContain('0 means zero');
    expect(system?.content).not.toContain('"nickname"');
    expect(system?.content).not.toContain('healthItems');
    expect(hourCount()).toBe(1);
  });

  it('falls through gateways then local when all remote fail', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'anything', 'en', (k) => `L:${k}`);

    expect(reply.source).toBe('local');
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual([
      'https://text.pollinations.ai/openai/chat/completions',
      'https://ch.at/v1/chat/completions',
      'https://flm.stonech.at/v1/chat/completions',
    ]);
    expect(reply.text.startsWith('L:')).toBe(true);
    expect(hourCount()).toBe(0);
  });

  it('records one rate hit when HTTP 429 is followed by a reply', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(httpStatus(429, '0'))
        .mockResolvedValueOnce(okChat('remote-ok'));
      vi.stubGlobal('fetch', fetchMock);

      const pending = fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);
      await vi.advanceTimersByTimeAsync(13_000);
      const reply = await pending;

      expect(reply).toMatchObject({ text: 'remote-ok', source: 'remote', provider: 'chat' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(hourCount()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips remote when online is off', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const reply = await fetchChatReply(mockDb(false), 'fuel', 'en', (k) => k);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reply.source).toBe('local');
    expect(hourCount()).toBe(0);
  });

  it('skips remote when device rate limited', async () => {
    const now = new Date();
    const hourKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}`;
    const dayKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}`;
    localStorage.setItem(
      RATE_KEY,
      JSON.stringify({
        hourKey,
        hourCount: ASSISTANT_RATE_HOUR,
        dayKey,
        dayCount: ASSISTANT_RATE_DAY,
      }),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reply.source).toBe('local');
    expect(hourCount()).toBe(ASSISTANT_RATE_HOUR);
  });

  it('sends at most 6 prior turns plus the new user message', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('ok'));
    vi.stubGlobal('fetch', fetchMock);

    const history: ChatMessage[] = [];
    for (let i = 0; i < 10; i++) {
      history.push({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `m${i}`,
      });
    }

    await fetchChatReply(mockDb(true), 'newest', 'en', (k) => k, undefined, history);

    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as {
      messages: Array<{ role: string; content: string }>;
    };
    const nonSystem = body.messages.filter((m) => m.role !== 'system');
    // 6 history + 1 newest user
    expect(nonSystem).toHaveLength(7);
    expect(nonSystem.at(-1)).toEqual({ role: 'user', content: 'newest' });
    expect(nonSystem[0]!.content).toBe('m4');
  });

  it('skips the network for an empty question, an FAQ hint, and offline', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const empty = await fetchChatReply(mockDb(true), '   ', 'en', (k) => k);
    expect(empty).toEqual({ text: 'assistant.local.generic', source: 'local' });

    const hinted = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k, 'BREAKDOWN');
    expect(hinted.source).toBe('local');
    expect(hinted.text).toContain('advisor.answer.breakdownBody');

    vi.stubGlobal('navigator', { onLine: false });
    const offline = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);
    expect(offline.source).toBe('local');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(hourCount()).toBe(0);
  });

  it('does not call the network when there is no car', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const reply = await fetchChatReply(mockDb(true, false), 'fuel', 'en', (k) => k);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reply).toEqual({ text: 'assistant.local.noCar', source: 'local' });
    expect(hourCount()).toBe(0);
  });

  it('drops a scrambled Arabic reply and falls back local on the only gateway', async () => {
    const salad =
      'يحتاج المحرك crk211 إلى تغيير الزيت الكامل في أقرب وقت ممكن. brú567737 حصلت على ترزياح عجلة مت Öz دوم Casting Collier 3001570 exploits restée larinda مباراة حي ميكانيكلاى. دسترسى. لا أدري.';
    const fetchMock = vi.fn().mockResolvedValue(okChat(salad));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'نصيحة', 'ar', (k) => k);

    expect(reply.source).toBe('local');
    // One clean retry, then the local answer; a garbled reply never banners.
    // One clean retry per provider, three providers.
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(reply.remoteFailed).toBe(true);
    expect(readAssistantRemoteDown(localStorage)).toBe(false);
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as {
      max_tokens: number;
      reasoning_effort?: string;
    };
    expect(sent.max_tokens).toBe(ASSISTANT_THINKING_MAX_TOKENS);
    expect(sent.reasoning_effort).toBe('low');
  });

  it('strips a leaked thought and still accepts the Arabic answer', async () => {
    const open = '<' + 'think' + '>';
    const close = '</' + 'think' + '>';
    const fetchMock = vi
      .fn()
      .mockResolvedValue(okChat(`${open}plan in English${close} ظبط ضغط الكاوتش كل شهر.`));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'نصيحة', 'ar', (k) => k);

    expect(reply).toMatchObject({ text: 'ظبط ضغط الكاوتش كل شهر.', source: 'remote' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('starts every question at Pollinations and sends no key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('remote-ok'));
    vi.stubGlobal('fetch', fetchMock);

    await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);
    await fetchChatReply(mockDb(true), 'fuel again', 'en', (k) => k);

    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
      'https://text.pollinations.ai/openai/chat/completions',
      'https://text.pollinations.ai/openai/chat/completions',
    ]);
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
  });

  it('goes straight to ch.at on a Pollinations 402, with no wait and no reasoning hint', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(httpStatus(402, '40'))
      .mockResolvedValueOnce(okChat('from-chat'));
    vi.stubGlobal('fetch', fetchMock);
    const onWait = vi.fn();

    const reply = await fetchChatReply(
      mockDb(true), 'fuel', 'en', (k) => k, undefined, [], null, undefined, onWait,
    );

    expect(reply).toMatchObject({ text: 'from-chat', source: 'remote', provider: 'chat' });
    expect(onWait).not.toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[1]![0])).toBe('https://ch.at/v1/chat/completions');
    const body = JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string) as {
      model: string;
      reasoning_effort?: string;
    };
    expect(body.model).toBe('gpt-4o');
    expect(body.reasoning_effort).toBeUndefined();
    // Pollinations rests for its 40s + padding; the next question skips it.
    expect(cooldownLeftSec(localStorage, 'pollinations')).toBeGreaterThan(40);
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(okChat('again'));
    await fetchChatReply(mockDb(true), 'second question', 'en', (k) => k);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://ch.at/v1/chat/completions');
  });

  it('falls on to flm when ch.at is also refused, and reads only message.content', async () => {
    const flmBody = {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'flm-ok', reasoning: 'secret scratchpad' } }],
      }),
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(httpStatus(402, '40'))
      .mockResolvedValueOnce(httpStatus(429))
      .mockResolvedValueOnce(flmBody);
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);

    expect(reply).toMatchObject({ text: 'flm-ok', provider: 'flm' });
    expect(reply.text).not.toContain('scratchpad');
  });

  it('skips a provider that is down and tries it again only after its rest', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(okChat('from-chat'));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchChatReply(mockDb(true), 'one', 'en', (k) => k);
    expect(first).toMatchObject({ provider: 'chat' });
    await fetchChatReply(mockDb(true), 'two', 'en', (k) => k);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u.includes('pollinations'))).toHaveLength(1);
  });

  it('falls back to local after a timeout on the gateway', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => `L:${k}`);

    expect(reply.source).toBe('local');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('answers with a busy hint when the gateway is rate-limiting (429)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(httpStatus(429, '120'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k, p) => `L:${k}:${p?.['n'] ?? ''}`);

    expect(reply.source).toBe('local');
    expect(reply.text).toBe('L:assistant.busy:126');
    expect(reply.remoteFailed).toBeUndefined();
    expect(hourCount()).toBe(0);
  });

  it('answers with a busy hint when the free tier demands payment (402) beyond the wait cap', async () => {
    const fetchMock = vi.fn().mockResolvedValue(httpStatus(402, '600'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k, p) => `L:${k}:${p?.['n'] ?? ''}`);

    expect(reply.source).toBe('local');
    expect(reply.text).toBe('L:assistant.busy:606');
    expect(reply.remoteFailed).toBeUndefined();
    expect(readAssistantRemoteDown(localStorage)).toBe(false);
  });

  it('waits out the cooldown when every provider is busy, then answers online', async () => {
    vi.useFakeTimers();
    try {
      const onWait = vi.fn();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(httpStatus(402, '30'))
        .mockResolvedValueOnce(httpStatus(402, '30'))
        .mockResolvedValueOnce(httpStatus(402, '30'))
        .mockResolvedValueOnce(okChat('remote-ok'));
      vi.stubGlobal('fetch', fetchMock);

      const pending = fetchChatReply(
        mockDb(true), 'fuel', 'en', (k) => k, undefined, [], null, undefined, onWait,
      );
      await vi.advanceTimersByTimeAsync(36_000);
      const reply = await pending;

      expect(reply).toMatchObject({ text: 'remote-ok', source: 'remote', provider: 'pollinations' });
      expect(onWait).toHaveBeenCalledWith(36);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(readAssistantRemoteDown(localStorage)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never reports a stale quota hint as busy when the retry hits an outage', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(httpStatus(402, '30'))
        .mockResolvedValueOnce(httpStatus(503));
      vi.stubGlobal('fetch', fetchMock);

      const pending = fetchChatReply(
        mockDb(true),
        'fuel',
        'en',
        (k, p) => `L:${k}:${p?.['n'] ?? ''}`,
      );
      await vi.advanceTimersByTimeAsync(36_000);
      const reply = await pending;

      expect(reply.remoteFailed).toBe(true);
      expect(reply.text.startsWith('L:assistant.busy')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks once more when the answer comes back unusable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okChat('the fuel economy looks fine overall'))
      .mockResolvedValueOnce(okChat('ظبط ضغط الكاوتش.'));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'ازاي احسن الاستهلاك', 'ar', (k) => k);

    expect(reply).toMatchObject({ text: 'ظبط ضغط الكاوتش.', source: 'remote' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reuses a cached answer for the same question and car, without another call', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('remote-ok'));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);
    const second = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);

    expect(first).toMatchObject({ text: 'remote-ok', source: 'remote' });
    expect(second).toMatchObject({ text: 'remote-ok', source: 'remote' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('spends no device slot on dead gateways and keeps a sticky down flag', async () => {
    const fetchMock = vi.fn().mockResolvedValue(httpStatus(503));
    vi.stubGlobal('fetch', fetchMock);

    const reply = await fetchChatReply(mockDb(true), 'fuel', 'en', (k) => k);

    expect(reply.source).toBe('local');
    expect(reply.remoteFailed).toBe(true);
    expect(hourCount()).toBe(0);
    expect(readAssistantRemoteDown(localStorage)).toBe(true);

    // Providers rest after an outage; once the rest is over the next question gets through.
    localStorage.removeItem('drivelog.free-llm.cooldowns.v1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okChat('remote-ok')));
    const recovered = await fetchChatReply(mockDb(true), 'fuel again', 'en', (k) => k);

    expect(recovered).toMatchObject({ text: 'remote-ok', source: 'remote' });
    expect(readAssistantRemoteDown(localStorage)).toBe(false);
    expect(hourCount()).toBe(1);
  });
});

describe('fetchFreeCoachText', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('calls the gateway when the lines name a part', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(okChat('فلتر التكييف مستحق. ابدأ بيه النهارده. وبعد كده البطارية.'));
    vi.stubGlobal('fetch', fetchMock);

    const text = await fetchFreeCoachText(
      'ar',
      'مدرب',
      'مستعجل\n- فلتر التكييف — مستحق — 0 كم\nبعده\n- زيت المحرك — قريب — 400 كم',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const sent = JSON.parse((init as RequestInit).body as string) as {
      messages: { content: string }[];
    };
    const user = sent.messages.map((message) => message.content).join('\n');
    expect(user).toContain('فلتر التكييف — مستحق — 0 كم');
    expect(user).not.toMatch(/VIN/);
    expect(text).toContain('فلتر التكييف');
  });

  it('drops a non-Arabic reply', async () => {
    vi.stubGlobal('fetch', async () => okChat('Check the cabin filter and the battery today.'));
    await expect(fetchFreeCoachText('ar', 'coach', 'مستعجل\n- فلتر')).resolves.toBeNull();
  });

  it('sends nothing once the page that asked is gone', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okChat('فلتر التكييف مستحق.'));
    vi.stubGlobal('fetch', fetchMock);
    const gone = AbortSignal.abort();
    await expect(fetchFreeCoachText('ar', 'coach', 'مستعجل\n- فلتر', gone)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('usableCoachText', () => {
  it('rejects the scrambled health insight and keeps a normal Arabic tip', () => {
    const salad =
      'يحتاج المحرك crk211 إلى تغيير الزيت Casting Collier exploits restée larinda لا أدري';
    expect(usableCoachText(salad, 'ar')).toBeNull();
    expect(usableCoachText('خلي التنك مليان لما تعبّي عشان الحساب يطلع مظبوط.', 'ar')).toContain(
      'التنك',
    );
    expect(usableCoachText('ما هذه शहर سنة؟', 'ar')).toBeNull();
    expect(usableCoachText('Check tire pressure.', 'en')).toBe('Check tire pressure.');
  });

  it('keeps a multi-line Arabic answer (the real reply shape)', () => {
    const reply =
      'ديمو هاتش استهلاكها آخر مرة ١٣٫٨ لتر لكل ١٠٠ كم\n\nخفف السرعة وخليها ثابتة\nبلاش تسارع وفرملة مفاجئة\nظبط ضغط الكاوتش وافحصه\nاعمل صيانة دورية';
    expect(usableCoachText(reply, 'ar')).toBe(reply);
  });
});
