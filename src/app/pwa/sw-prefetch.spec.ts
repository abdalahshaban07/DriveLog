import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The deployed service worker must not prefetch the OCR / PDF engines: they are
 * megabytes and only load when someone scans. `scripts/ngsw-lazy-ocr.mjs` moves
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

  it('builds for the Pages subpath so assets do not 404 at the domain root', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const workflow = read('.github/workflows/pages.yml');
    // A build without --base-href /DriveLog/ ships <base href="/">: main-*.js, styles and the SW
    // all resolve to the domain root, return 404, and the site opens as an empty beige page.
    expect(pkg.scripts['build:pages']).toContain('--base-href /DriveLog/');
    expect(workflow).toContain('npm run build:pages');
    expect(workflow).toContain('index.html base href is not /DriveLog/');
  });
});
