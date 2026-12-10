import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The deployed service worker must not prefetch the OCR / PDF engines: they are
 * ~13.5 MB and only load when someone scans. `scripts/ngsw-lazy-ocr.mjs` moves
 * them into a lazy `engines` group, and it only runs through `npm run build` —
 * so CI has to call that script, not `ng build` directly. It did not once.
 */
// Paths are from the project root (vitest's cwd). new URL(..., import.meta.url)
// makes Vite treat the argument as a bundled asset and refuse the file.
const read = (path: string): string => readFileSync(path, 'utf8');

describe('service-worker build', () => {
  it('builds through the script that moves the engines out of prefetch', () => {
    const workflow = read('.github/workflows/pages.yml');
    const buildLines = workflow
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.includes('ng build') || line.includes('npm run build'));
    expect(buildLines.length).toBeGreaterThan(0);
    for (const line of buildLines) {
      expect(line).toContain('npm run build');
    }
  });

  it('keeps the post-build step in the build script', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['build']).toContain('ng build');
    expect(pkg.scripts['build']).toContain('scripts/ngsw-lazy-ocr.mjs');
  });
});
