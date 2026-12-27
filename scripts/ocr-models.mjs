#!/usr/bin/env node
/**
 * The phone app reads receipts without internet, so its build carries the two
 * models the website downloads on the first scan (src/app/domain/receipt-ocr-worker.ts).
 * They land in native/public/ocr, which git ignores. A file that is not byte for
 * byte the one this was tried with stops the build.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST =
  'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/';
const MODELS = {
  'PP-OCRv6_tiny_det_onnx_infer.tar':
    'ff6ab415b0a6e0c488550f2fb5d5046f1719848df220b2dc21b56402a65bc05d',
  'arabic_PP-OCRv5_mobile_rec_onnx_infer.tar':
    '9bd3ac8530211c961a173496059b6d12917ef2fb587f3014f128d99ac8422731',
};
const TRIES = 4;

const folder = join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'public', 'ocr');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function have(file, hash) {
  try {
    return sha256(readFileSync(file)) === hash;
  } catch {
    return false;
  }
}

async function download(name, hash) {
  let problem;
  for (let i = 1; i <= TRIES; i++) {
    try {
      const res = await fetch(HOST + name, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (sha256(bytes) !== hash) {
        throw new Error(`wrong file: ${bytes.length} bytes, sha256 ${sha256(bytes)}`);
      }
      return bytes;
    } catch (e) {
      problem = e;
      console.warn(`${name}, try ${i} of ${TRIES}: ${e.message}`);
      await new Promise((done) => setTimeout(done, i * 3000));
    }
  }
  throw new Error(`${name} could not be downloaded`, { cause: problem });
}

mkdirSync(folder, { recursive: true });
for (const [name, hash] of Object.entries(MODELS)) {
  const file = join(folder, name);
  if (!have(file, hash)) {
    writeFileSync(file, await download(name, hash));
  }
  console.log(`${name} is ready`);
}
