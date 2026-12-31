/**
 * Puts the built pages in an APK that is already built, with a build number of its own.
 * Gradle needs two minutes for the Android side, which most changes do not touch.
 *
 *   node scripts/pages-into-apk.mjs <ready.apk> <pages folder> <build> <out.apk>
 *
 * Signs with ANDROID_KEYSTORE_FILE, ANDROID_KEY_ALIAS and ANDROID_KEYSTORE_PASSWORD.
 * Needs zip and Android's build tools, so it runs on GitHub.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** android:versionCode, by the number Android knows it by. */
const VERSION_CODE = 0x0101021b;

/** Changes the build number in a compiled AndroidManifest.xml. */
export function withBuild(manifest, build) {
  const xml = Buffer.from(manifest);
  const names = [];
  for (let at = 8; at < xml.length; at += xml.readUInt32LE(at + 4)) {
    const kind = xml.readUInt16LE(at);
    if (kind === 0x0180) {
      const end = at + xml.readUInt32LE(at + 4);
      for (let i = at + 8; i < end; i += 4) {
        names.push(xml.readUInt32LE(i));
      }
    }
    // The first element is <manifest>.
    if (kind === 0x0102) {
      const element = at + 16;
      const first = element + xml.readUInt16LE(element + 8);
      const size = xml.readUInt16LE(element + 10);
      const count = xml.readUInt16LE(element + 12);
      for (let i = 0; i < count; i++) {
        const attribute = first + i * size;
        if (names[xml.readUInt32LE(attribute + 4)] === VERSION_CODE) {
          xml.writeUInt32LE(build, attribute + 16);
          return xml;
        }
      }
      break;
    }
  }
  throw new Error('no versionCode in the manifest');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [ready, pages, build, out] = process.argv.slice(2);
  if (!/^[1-9]\d*$/.test(build ?? '') || !out) {
    throw new Error('usage: pages-into-apk.mjs <ready.apk> <pages folder> <build> <out.apk>');
  }
  const run = (tool, args, options = {}) =>
    execFileSync(tool, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options });
  const versions = join(process.env.ANDROID_HOME, 'build-tools');
  const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const tools = join(versions, readdirSync(versions).sort(byNumber).at(-1));

  const dir = mkdtempSync(join(tmpdir(), 'apk-'));
  const apk = join(dir, 'app.apk');
  copyFileSync(ready, apk);
  const manifest = execFileSync('unzip', ['-p', apk, 'AndroidManifest.xml']);
  writeFileSync(join(dir, 'AndroidManifest.xml'), withBuild(manifest, Number(build)));
  cpSync(pages, join(dir, 'assets/public'), { recursive: true });
  // Two files that Capacitor adds to the pages.
  run('unzip', ['-q', '-o', apk, 'assets/public/cordova*.js', '-d', dir]);
  run('zip', ['-q', '-d', apk, 'assets/public/*']);
  run('zip', ['-q', '-r', '-X', '-n', '.png:.jpg:.webp', apk, 'AndroidManifest.xml', 'assets'], {
    cwd: dir,
  });
  run(join(tools, 'zipalign'), ['-P', '16', '-f', '4', apk, resolve(out)]);
  run(join(tools, 'apksigner'), [
    'sign',
    '--ks',
    process.env.ANDROID_KEYSTORE_FILE,
    '--ks-key-alias',
    process.env.ANDROID_KEY_ALIAS,
    '--ks-pass',
    'env:ANDROID_KEYSTORE_PASSWORD',
    '--v4-signing-enabled',
    'false',
    resolve(out),
  ]);
  rmSync(dir, { recursive: true, force: true });
}
