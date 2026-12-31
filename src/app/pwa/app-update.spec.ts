import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdate, newerRelease } from './app-update';

const url = (name: string) =>
  `https://github.com/abdalahshaban07/DriveLog/releases/download/x/${name}`;
const release = (tag: string, name: string, extra: object = {}) => ({
  tag_name: tag,
  assets: [{ name, browser_download_url: url(name) }],
  ...extra,
});

describe('a newer app', () => {
  it('is the published one with the highest build', () => {
    const list = [
      release('app-v0.9.1', 'drivelog-0.9-57.apk'),
      release('app-v0.10.0', 'drivelog-0.10-101.apk'),
      release('app-v0.9.2', 'drivelog-0.9-60.apk'),
    ];
    expect(newerRelease(list, 57)).toEqual({
      version: '0.10',
      build: 101,
      url: url('drivelog-0.10-101.apk'),
    });
    expect(newerRelease(list, 101)).toBeNull();
    expect(newerRelease(list, 500)).toBeNull();
  });

  it('is never a draft, another kind of release, or a file from somewhere else', () => {
    const elsewhere = {
      tag_name: 'app-v9',
      assets: [{ name: 'drivelog-9-900.apk', browser_download_url: 'https://example.com/x.apk' }],
    };
    expect(
      newerRelease(
        [
          release('app-v1', 'drivelog-1.0-70.apk', { draft: true }),
          release('v1', 'drivelog-1.0-71.apk'),
          release('app-v1', 'source.zip'),
          elsewhere,
        ],
        1,
      ),
    ).toBeNull();
  });

  it('is nothing when GitHub answers with something else', () => {
    for (const answer of [null, { message: 'rate limit' }, [null], [{}], [{ tag_name: 'app-v1' }]]) {
      expect(newerRelease(answer, 1)).toBeNull();
    }
  });
});

describe('an app that brings its own updates', () => {
  afterEach(() => localStorage.clear());

  it('offers a new file only when it is newer than the pages it has or has downloaded', () => {
    const found = { version: '0.9', build: 70, url: url('drivelog-0.9-70.apk') };
    localStorage.setItem('drivelog.app.update', JSON.stringify({ found }));
    const update = TestBed.inject(AppUpdate);
    update.installed.set({ version: '0.9', build: 65 });
    expect(update.offer()).toEqual(found);
    update.ready.set(70);
    expect(update.offer()).toBeNull();
    update.ready.set(0);
    update.installed.set({ version: '0.9', build: 71 });
    expect(update.newer()).toBeNull();
  });
});

describe('an update on its way', () => {
  const g = globalThis as { Capacitor?: unknown };
  let tell: (data: { done: number; total: number }) => void;
  let pages: { build: number; ready: number };
  let found: () => Promise<{ build: number; ready: number }>;
  const looks: { ifDue?: boolean }[] = [];
  const opened = vi.fn();
  let visible: DocumentVisibilityState;

  const Phone = {
    addListener: async (_: string, listener: typeof tell) => void (tell = listener),
    pages: async () => pages,
    lookForPages: (options: { ifDue?: boolean }) => (looks.push(options), found()),
    fromStore: async () => ({ fromStore: true }),
    openNewPages: async () => opened(),
  };
  const started = async (): Promise<AppUpdate> => {
    const update = TestBed.inject(AppUpdate);
    Object.assign(update, { load: async () => ({ Phone }) });
    await update.start();
    return update;
  };
  const go = (state: DocumentVisibilityState): void => {
    visible = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    g.Capacitor = { isNativePlatform: () => true };
    pages = { build: 60, ready: 0 };
    found = async () => pages;
    looks.length = 0;
    opened.mockClear();
    visible = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  });
  afterEach(() => {
    delete g.Capacitor;
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('shows the download, then a button, and nothing without an update', async () => {
    const update = await started();
    expect(update.step()).toBeNull();
    let finish = (): void => undefined;
    found = () => new Promise((done) => (finish = () => done({ build: 60, ready: 62 })));
    const looking = update.check();
    tell({ done: 1, total: 4 });
    expect([update.step(), update.progress()]).toEqual(['downloading', 25]);
    await vi.waitFor(() => expect(looks).toHaveLength(2));
    finish();
    await looking;
    expect([update.step(), update.progress()]).toEqual(['ready', null]);
    update.hide();
    expect(update.step(), 'put away').toBeNull();
    expect(opened).not.toHaveBeenCalled();
    update.openReady();
    expect(update.step()).toBe('opening');
    await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
  });

  it('says once that the version is new', async () => {
    localStorage.setItem('drivelog.app.update', JSON.stringify({ ran: 60 }));
    pages = { build: 62, ready: 0 };
    expect((await started()).step()).toBe('done');
    TestBed.resetTestingModule();
    expect((await started()).step()).toBeNull();
  });

  it('opens a finished one after a minute away, unless something was typed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    pages = { build: 60, ready: 62 };
    await started();
    go('hidden');
    vi.setSystemTime(Date.now() + 30_000);
    go('visible');
    expect(opened, 'only half a minute').not.toHaveBeenCalled();

    const field = document.body.appendChild(document.createElement('input'));
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.remove();
    go('hidden');
    vi.setSystemTime(Date.now() + 90_000);
    go('visible');
    await Promise.resolve();
    expect(opened, 'a form with text in it').not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    await started();
    go('hidden');
    vi.setSystemTime(Date.now() + 90_000);
    go('visible');
    await vi.waitFor(() => expect(opened).toHaveBeenCalled());
  });

  it('answers the button on the About page', async () => {
    const update = await started();
    expect(looks.at(-1)).toEqual({ ifDue: true });
    await update.check(Date.now(), true);
    expect(looks.at(-1)).toEqual({ ifDue: false });
    expect(update.answer()).toBe('newest');
    found = () => Promise.reject(new Error('no internet'));
    await update.check(Date.now(), true);
    expect(update.answer()).toBe('offline');
    found = async () => ({ build: 60, ready: 62 });
    await update.check(Date.now(), true);
    expect([update.answer(), update.step()]).toEqual([null, 'ready']);
  });
});
