import { describe, expect, it } from 'vitest';
import { pdfJobDoc, type PdfJob } from './pdf-job';
import type { ExportPdfCopy } from './export-history';

/**
 * The document holds functions (page background, footer, table layout), so it
 * cannot cross to the worker: posting it threw DataCloneError and every export
 * silently fell back to the main thread. Jobs must stay plain data.
 */
const copy: ExportPdfCopy = {
  title: 'تقرير',
  generated: 'اتعمل 2026-12-10',
  summary: 'الملخص',
  entries: 'إجمالي السجلات',
  totalCost: 'إجمالي التكلفة',
  columnHeaders: ['التاريخ', 'المكان', 'العداد', 'اللترات', 'سعر اللتر', 'التكلفة', 'نوع البنزين', 'ملاحظات'],
};

const fill = {
  id: 'f1',
  carId: 'car-a',
  date: '2026-12-01',
  odometer: 50000,
  liters: 40,
  cost: 500,
  tankFull: true,
  fuelGrade: 'gasoline92',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as never;

const jobs: PdfJob[] = [
  { kind: 'fillUps', rows: [fill], copy, opts: { rtl: true } },
  { kind: 'maintenance', rows: [], copy, opts: { rtl: false } },
  {
    kind: 'passport',
    data: { car: { nickname: 'الكورولا' }, fillUps: [], documents: [], maintenance: [] } as never,
    copy: { title: 'جواز', generated: 'اتعمل', summary: '' } as never,
    opts: { rtl: true },
  },
];

describe('pdf jobs', () => {
  it('stay structured-cloneable, so they reach the worker', () => {
    for (const job of jobs) {
      expect(() => structuredClone(job)).not.toThrow();
    }
  });

  it('build a document for the history kinds', () => {
    // The passport needs a full car + copy fixture; the clone check above is what
    // the worker actually depends on.
    for (const job of jobs.slice(0, 2)) {
      const doc = pdfJobDoc(job);
      expect(doc['content']).toBeTruthy();
      expect(doc['pageSize']).toBe('A4');
    }
  });
});
