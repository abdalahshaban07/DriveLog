import { carPassportDoc, type PassportCopy, type PassportData } from './car-passport';
import {
  fillUpsPdfDoc,
  maintenancePdfDoc,
  type ExportPdfCopy,
  type FillUpPdfOptions,
  type MaintenancePdfOptions,
} from './export-history';
import type { FillUp, Maintenance } from './models';
import { pdfBytes } from './pdf-theme';

/**
 * A report request, not a document. The document holds functions (page
 * background, footer page numbers, table layout callbacks) that cannot cross to
 * a worker, so the worker gets the data and builds the document itself.
 */
export type PdfJob =
  | { kind: 'fillUps'; rows: FillUp[]; copy: ExportPdfCopy; opts?: FillUpPdfOptions }
  | { kind: 'maintenance'; rows: Maintenance[]; copy: ExportPdfCopy; opts?: MaintenancePdfOptions }
  | { kind: 'passport'; data: PassportData; copy: PassportCopy; opts: { rtl: boolean } };

export function pdfJobDoc(job: PdfJob): Record<string, unknown> {
  switch (job.kind) {
    case 'fillUps':
      return fillUpsPdfDoc(job.rows, job.copy, job.opts);
    case 'maintenance':
      return maintenancePdfDoc(job.rows, job.copy, job.opts);
    case 'passport':
      return carPassportDoc(job.data, job.copy, job.opts);
  }
}

/** Build and render one report. Runs on the main thread or inside the worker. */
export function pdfJobBytes(job: PdfJob): Promise<Uint8Array> {
  return pdfBytes(pdfJobDoc(job));
}
