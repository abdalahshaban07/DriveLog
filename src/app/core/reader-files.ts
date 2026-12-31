import { signal } from '@angular/core';
import FILES from '../domain/ocr-files.json';
import { isNative } from './platform';

/**
 * The four files that read a receipt, 15 MB together. They are not in the app: the first scan
 * downloads them (or a quiet moment on Wi-Fi, see native-shell.ts) and they stay on the device,
 * so every scan after that works without internet.
 */

const SITE = 'https://abdalahshaban07.github.io/DriveLog/';
const KEPT = 'drivelog-reader';

type ReaderFile = (typeof FILES)[number];
type Files = Record<string, Blob>;

/** How much of the download is here, 0 to 100, or null when there is none going on. */
export const readerDownload = signal<number | null>(null);
/** False until all of them are on this device. */
export const readerIsHere = signal(false);
export const READER_MB = Math.round(FILES.reduce((sum, file) => sum + file.packed, 0) / 1e6);

let running: Promise<Files> | null = null;

const address = (file: ReaderFile): string =>
  new URL(`ocr/${file.name}.gz`, isNative() ? SITE : document.baseURI).href;
/** The hash is the name, so a file that changes with an update is downloaded again. */
const key = (file: ReaderFile): string => new URL(`ocr/kept/${file.sha256}`, location.origin).href;

async function keptFiles(): Promise<Cache | null> {
  return typeof caches === 'undefined' ? null : caches.open(KEPT).catch(() => null);
}

export async function checkReader(): Promise<boolean> {
  const kept = await keptFiles();
  const found = kept ? await Promise.all(FILES.map((file) => kept.match(key(file)))) : [null];
  readerIsHere.set(found.every(Boolean));
  return readerIsHere();
}

/** All of them, by name. Only one download runs, whoever asked for it. */
export function readerFiles(): Promise<Files> {
  running ??= load().finally(() => {
    running = null;
    readerDownload.set(null);
  });
  return running;
}

async function load(): Promise<Files> {
  const kept = await keptFiles();
  const here = new Map<string, number>();
  const total = FILES.reduce((sum, file) => sum + file.packed, 0);
  const got = (file: ReaderFile, bytes: number): void => {
    here.set(file.name, Math.min(bytes, file.packed));
    const done = [...here.values()].reduce((a, b) => a + b, 0);
    readerDownload.set(Math.floor((done / total) * 100));
  };
  const blobs = await Promise.all(
    FILES.map(async (file) => {
      const mine = await kept?.match(key(file));
      if (mine) {
        here.set(file.name, file.packed);
        return ready(file, await mine.blob());
      }
      const packed = await download(file, (bytes) => got(file, bytes));
      // A full phone still reads this receipt. It only downloads again next time.
      await kept?.put(key(file), new Response(packed)).catch(() => undefined);
      return ready(file, packed);
    }),
  );
  if (kept) {
    const names = new Set(FILES.map(key));
    const old = (await kept.keys()).filter((request) => !names.has(request.url));
    await Promise.all(old.map((request) => kept.delete(request)));
  }
  await checkReader();
  return Object.fromEntries(FILES.map((file, i) => [file.name, blobs[i]!]));
}

/** From our site, packed. When that fails, from where the file was made. */
async function download(file: ReaderFile, got: (bytes: number) => void): Promise<Blob> {
  let problem: unknown;
  for (const url of [address(file), file.from]) {
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let bytes = 0;
      const reader = res.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        chunks.push(part.value);
        bytes += part.value.length;
        got(bytes);
      }
      const blob = new Blob(chunks);
      await check(file, await unpacked(blob));
      return blob;
    } catch (e) {
      problem = e;
      console.warn(`${file.name} from ${url}:`, e);
    }
  }
  throw problem;
}

async function check(file: ReaderFile, blob: Blob): Promise<void> {
  // Plain http on a local network has no hashes. The live site and the phone always do.
  const hash = await globalThis.crypto?.subtle?.digest('SHA-256', await blob.arrayBuffer());
  if (hash) {
    const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== file.sha256) {
      throw new Error('another file');
    }
  }
}

/** A server may also unpack it on the way, so this looks at the bytes and not at the name. */
async function unpacked(blob: Blob): Promise<Blob> {
  const start = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return start[0] === 0x1f && start[1] === 0x8b
    ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob()
    : blob;
}

async function ready(file: ReaderFile, blob: Blob): Promise<Blob> {
  const type = file.name.endsWith('.wasm') ? 'application/wasm' : '';
  return new Blob([await unpacked(blob)], { type });
}
