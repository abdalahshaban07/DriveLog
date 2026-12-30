/**
 * A fingerprint of everything that only an APK can bring: the Android project, its plugins,
 * and the files that an update leaves out. The APK and every update carry it, and the app
 * takes only updates with its own (WebUpdate.java).
 *
 *   node scripts/native-code.mjs           writes it next to the built pages
 *   node scripts/native-code.mjs --print   only prints it
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export function nativeCode() {
  // Git's own hashes, so line endings and folders on this computer make no difference.
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-s',
      '--',
      'android',
      ':!android/app/src/test',
      'capacitor.config.ts',
      'native/public',
      'scripts/ocr-models.mjs',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  const { dependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const plugins = Object.entries(dependencies).filter(([name]) => /capacitor|capawesome/.test(name));
  return createHash('sha256')
    .update(files + JSON.stringify(plugins))
    .digest('hex')
    .slice(0, 16);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = nativeCode();
  if (!process.argv.includes('--print')) {
    writeFileSync(join(root, 'dist/native/browser/native-code.txt'), code);
  }
  console.log(code);
}
