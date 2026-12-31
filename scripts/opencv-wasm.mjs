#!/usr/bin/env node
/**
 * OpenCV (used by the receipt reader) arrives as one JavaScript file with its
 * engine inside as text, which packs a third larger than the engine itself.
 * This puts the engine next to it as opencv.wasm, which the reader downloads on the
 * first scan with the rest (src/app/core/reader-files.ts). Every build script runs it
 * first. Without it the reader still works, only larger.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const START = 'var wasmBinaryFile="data:application/octet-stream;base64,';
const END = '";if(!isDataURI(wasmBinaryFile)){wasmBinaryFile=locateFile(wasmBinaryFile)}';
const SPLIT =
  'var wasmBinaryFile=globalThis.opencvWasm||new URL("ocr/opencv.wasm",document.baseURI).href;';

/** The two files, or null when there is nothing to split. */
export function splitOpencv(source) {
  const from = source.indexOf(START);
  const to = source.indexOf(END, from);
  if (from < 0 || to < 0) {
    return null;
  }
  const wasm = Buffer.from(source.slice(from + START.length, to), 'base64');
  if (!wasm.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))) {
    throw new Error('opencv.js no longer carries a WebAssembly file where it used to');
  }
  return { js: source.slice(0, from) + SPLIT + source.slice(to + END.length), wasm };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = join(
    dirname(fileURLToPath(import.meta.url)),
    '../node_modules/@techstark/opencv-js/dist',
  );
  const file = join(folder, 'opencv.js');
  const source = readFileSync(file, 'utf8');
  const parts = splitOpencv(source);
  if (parts) {
    // The engine first: a half-finished run must not leave the script without it.
    writeFileSync(join(folder, 'opencv.wasm'), parts.wasm);
    writeFileSync(file, parts.js);
    console.log(`opencv.wasm: ${parts.wasm.length} bytes`);
  } else if (!source.includes(SPLIT)) {
    throw new Error('opencv.js has a new shape; scripts/opencv-wasm.mjs needs a look');
  }
}
