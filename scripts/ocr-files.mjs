#!/usr/bin/env node
/**
 * The files that read a receipt (src/app/domain/ocr-files.json), packed for the website.
 * The website and the phone app download them from there on the first scan, and keep them
 * (src/app/core/reader-files.ts). Two come from node_modules. The two models come from the live
 * site, from the app-live release, or from the people who made them, whose server is slow. A file that is not byte
 * for byte the one this was tried with stops the build.
 *
 *   node scripts/ocr-files.mjs <folder>
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const LIVE = 'https://abdalahshaban07.github.io/DriveLog/ocr/';
const RELEASE = 'https://github.com/abdalahshaban07/DriveLog/releases/download/app-live/';
const TRIES = 3;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = JSON.parse(readFileSync(join(root, 'src/app/domain/ocr-files.json'), 'utf8'));
/** Kept between builds on one computer. Git ignores it with the rest of node_modules. */
const kept = join(root, 'node_modules/.cache/drivelog-ocr');
const PACKAGES = ['onnxruntime-web/dist', '@techstark/opencv-js/dist'];
const right = (file, bytes) => createHash('sha256').update(bytes).digest('hex') === file.sha256;

function here(file) {
  const places = [kept, ...PACKAGES.map((name) => join(root, 'node_modules', name))];
  for (const place of places) {
    try {
      const bytes = readFileSync(join(place, file.name));
      if (right(file, bytes)) {
        return bytes;
      }
    } catch {
      // Not in this one.
    }
  }
  return null;
}

async function get(file, url, unpack) {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const bytes = unpack(Buffer.from(await res.arrayBuffer()));
  if (!right(file, bytes)) {
    throw new Error(`another file: ${bytes.length} bytes`);
  }
  return bytes;
}

async function download(file) {
  if (file.from.includes('/onnxruntime-web@') || file.name === 'opencv.wasm') {
    throw new Error(`${file.name} in node_modules is another one: update ocr-files.json and try a scan`);
  }
  let problem;
  for (let i = 1; i <= TRIES; i++) {
    for (const [url, unpack] of [
      [`${LIVE}${file.name}.gz`, gunzipSync],
      [`${RELEASE}${file.name}.gz`, gunzipSync],
      [file.from, (bytes) => bytes],
    ]) {
      try {
        return await get(file, url, unpack);
      } catch (e) {
        problem = e;
        console.warn(`${url}, try ${i} of ${TRIES}: ${e.message}`);
      }
    }
  }
  throw new Error(`${file.name} could not be downloaded`, { cause: problem });
}

const folder = process.argv[2];
if (!folder) {
  throw new Error('usage: ocr-files.mjs <folder>');
}
mkdirSync(folder, { recursive: true });
mkdirSync(kept, { recursive: true });
await Promise.all(
  FILES.map(async (file) => {
    let bytes = here(file);
    if (!bytes) {
      bytes = await download(file);
      writeFileSync(join(kept, file.name), bytes);
    }
    const packed = gzipSync(bytes, { level: 9 });
    writeFileSync(join(folder, `${file.name}.gz`), packed);
    console.log(`${file.name}.gz: ${packed.length} bytes`);
  }),
);
