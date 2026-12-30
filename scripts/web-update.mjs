/**
 * Packs the built pages as an update for the installed app, signed with the key of its APK.
 *
 *   node scripts/web-update.mjs <build> <out folder> [pages folder]
 *
 * Writes web-<build>.zip and web.json. The key comes from ANDROID_KEYSTORE_FILE and
 * ANDROID_KEYSTORE_PASSWORD. Needs zip and openssl, so it runs on GitHub.
 */
import { execFileSync } from 'node:child_process';
import { createHash, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeCode } from './native-code.mjs';

const [build, out, pages = 'dist/native/browser'] = process.argv.slice(2);
if (!/^[1-9]\d*$/.test(build ?? '') || !out) {
  throw new Error('usage: web-update.mjs <build> <out folder> [pages folder]');
}
if (!existsSync(join(pages, 'index.html'))) {
  throw new Error(`no pages in ${pages}`);
}

mkdirSync(out, { recursive: true });
const zip = resolve(out, `web-${build}.zip`);
rmSync(zip, { force: true });
// The receipt models are 30 MB and stay in the APK. The fingerprint is the APK's own.
execFileSync('zip', ['-q', '-r', '-X', '-9', zip, '.', '-x', 'ocr/*', 'native-code.txt'], {
  cwd: pages,
});

const file = readFileSync(zip);
const note = JSON.stringify({
  build: Number(build),
  native: nativeCode(),
  sha256: createHash('sha256').update(file).digest('hex'),
});
const key = execFileSync(
  'openssl',
  [
    'pkcs12',
    // The key file was made by an older openssl, and openssl 3 reads those only when asked.
    '-legacy',
    '-in',
    process.env.ANDROID_KEYSTORE_FILE,
    '-passin',
    'env:ANDROID_KEYSTORE_PASSWORD',
    '-nocerts',
    '-nodes',
  ],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
);
const pem = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/.exec(key)?.[0];
if (!pem) {
  throw new Error('no private key in the keystore');
}
const signature = sign('sha256', Buffer.from(note), pem).toString('base64');
writeFileSync(join(out, 'web.json'), JSON.stringify({ note, signature }));
console.log(`web-${build}.zip, ${(file.length / 1e6).toFixed(1)} MB`);
