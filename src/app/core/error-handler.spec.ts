import { isStaleChunkError, reloadOnceOnStaleChunk } from './error-handler';

describe('isStaleChunkError', () => {
  it('spots a missing lazy chunk', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/chunk-A.js'))).toBe(true);
    expect(isStaleChunkError(new Error('Loading chunk 12 failed'))).toBe(true);
  });
  it('ignores ordinary errors', () => {
    expect(isStaleChunkError(new Error('boom'))).toBe(false);
  });
});

describe('reloadOnceOnStaleChunk', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads one time for a stale chunk and then stays put', () => {
    let reloads = 0;
    const reload = () => reloads++;
    const error = new TypeError('Failed to fetch dynamically imported module: https://x/chunk-A.js');

    expect(reloadOnceOnStaleChunk(error, reload)).toBe(true);
    expect(reloads).toBe(1);

    // A second failure in the same tab must not reload again: that would be a loop.
    expect(reloadOnceOnStaleChunk(error, reload)).toBe(false);
    expect(reloads).toBe(1);
  });

  it('leaves ordinary boot failures to the visible message', () => {
    let reloads = 0;
    expect(reloadOnceOnStaleChunk(new Error('IndexedDB is blocked'), () => reloads++)).toBe(false);
    expect(reloads).toBe(0);
  });
});
