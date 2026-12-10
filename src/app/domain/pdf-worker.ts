/// <reference lib="webworker" />

import { pdfJobBytes, type PdfJob } from './pdf-job';

/**
 * Report building runs here so the page keeps painting while pdfmake lays out
 * tables and shapes Arabic. One job per worker: the caller terminates it.
 */
addEventListener('message', (event: MessageEvent<{ id: number; job: PdfJob }>) => {
  const { id, job } = event.data;
  pdfJobBytes(job).then(
    (bytes) => {
      postMessage({ id, bytes }, [bytes.buffer]);
    },
    (err: unknown) => {
      postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    },
  );
});
