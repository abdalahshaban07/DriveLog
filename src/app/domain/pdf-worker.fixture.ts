import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { pdfJobBytes, type PdfJob } from './pdf-job';

const FONT_FOLDERS = ['src/assets/fonts', 'node_modules/pdfmake-rtl/fonts/Roboto'];

/** The report worker for specs. It copies the job like a real one, so a function in it fails here too. */
class PdfWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;

  postMessage({ id, job }: { id: number; job: PdfJob }): void {
    pdfJobBytes(structuredClone(job)).then(
      (bytes) => this.onmessage?.({ data: { id, bytes } }),
      (error: unknown) => this.onmessage?.({ data: { id, error: String(error) } }),
    );
  }

  terminate(): void {
    this.onmessage = null;
  }
}

function font(url: string): Response {
  const name = url.split('/').pop() ?? '';
  for (const folder of FONT_FOLDERS) {
    try {
      return new Response(readFileSync(`${folder}/${name}`));
    } catch {
      // Not in this folder.
    }
  }
  return new Response(null, { status: 404 });
}

export function stubPdfWorker(): void {
  vi.stubGlobal('Worker', PdfWorker);
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(font(url)));
}
