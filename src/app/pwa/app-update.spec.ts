import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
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
