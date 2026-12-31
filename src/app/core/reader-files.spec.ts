import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FILES from '../domain/ocr-files.json';
import { checkReader, readerDownload, readerFiles, readerIsHere } from './reader-files';

const real = FILES.map((file) => ({ ...file }));
const kept = new Map<string, Response>();
const cache = {
  match: async (key: string) => kept.get(key)?.clone(),
  put: async (key: string, res: Response) => void kept.set(key, res),
  keys: async () => [...kept.keys()].map((url) => ({ url })),
  delete: async (request: { url: string }) => kept.delete(request.url),
};
const bytes = (name: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(`the file ${name}`);
const packed = async (name: string): Promise<ArrayBuffer> =>
  new Response(new Blob([bytes(name)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();

describe('the files that read a receipt', () => {
  let asked: string[];
  let answer: (url: string, name: string) => Promise<Response>;

  beforeEach(async () => {
    kept.clear();
    asked = [];
    // The page of these tests has a Blob without streams. This is the one a browser has.
    vi.stubGlobal('Blob', (await import('node:buffer')).Blob);
    for (const file of FILES) {
      const hash = await crypto.subtle.digest('SHA-256', bytes(file.name));
      file.sha256 = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      file.packed = (await packed(file.name)).byteLength;
    }
    answer = async (_, name) => new Response(await packed(name));
    vi.stubGlobal('caches', { open: async () => cache });
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return answer(url, FILES.find((f) => url === f.from || url.endsWith(`/${f.name}.gz`))!.name);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    FILES.forEach((file, i) => Object.assign(file, real[i]));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('come once from our site, and from the device after that', async () => {
    expect(await checkReader()).toBe(false);
    const files = await readerFiles();
    for (const { name } of FILES) {
      expect(await files[name]!.text()).toBe(`the file ${name}`);
    }
    expect(asked).toHaveLength(FILES.length);
    expect(asked.every((url) => url.endsWith('.gz'))).toBe(true);
    expect(readerIsHere()).toBe(true);
    expect(readerDownload()).toBeNull();

    asked = [];
    await readerFiles();
    expect(asked).toEqual([]);
  });

  it('download only once when two scans ask together', async () => {
    await Promise.all([readerFiles(), readerFiles()]);
    expect(asked).toHaveLength(FILES.length);
  });

  it('come from where they were made when our site gives another file', async () => {
    const made = answer;
    answer = async (url, name) =>
      url.endsWith('.gz') ? new Response('a page that says not found') : made(url, name);
    await readerFiles();
    expect(asked).toHaveLength(FILES.length * 2);
    expect(readerIsHere()).toBe(true);
  });

  it('are asked for again after a failure, and what arrived is kept', async () => {
    const made = answer;
    const last = FILES.at(-1)!.name;
    answer = async (url, name) => (name === last ? new Response('', { status: 503 }) : made(url, name));
    await expect(readerFiles()).rejects.toThrow('503');
    expect(readerDownload()).toBeNull();
    expect(await checkReader()).toBe(false);

    await vi.waitFor(() => expect(kept.size).toBe(FILES.length - 1));
    asked = [];
    answer = made;
    await readerFiles();
    expect(asked).toHaveLength(1);
    expect(readerIsHere()).toBe(true);
  });

  it('forget a file that an update replaced', async () => {
    kept.set(new URL('ocr/kept/old', location.origin).href, new Response('old'));
    await readerFiles();
    expect(kept.size).toBe(FILES.length);
  });
});
