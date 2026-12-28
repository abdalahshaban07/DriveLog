import { describe, expect, it } from 'vitest';
import { newerRelease } from './app-update';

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
