import { describe, expect, it } from 'vitest';
import { PDF, monthSection } from './pdf-theme';

/**
 * A month that runs onto a second page has to keep its title. The band is the
 * table's first header row so pdfmake repeats it; as a standalone node it
 * disappeared on every continuation page.
 */
const section = monthSection({
  rtl: true,
  month: 'ديسمبر',
  year: '2026',
  headers: ['التاريخ', 'المكان', 'ملاحظات'],
  ratios: [0.2, 0.3, 0.5],
  rows: [['01/12/2026', 'محطة', '—']],
  footer: { itemsLabel: 'البنود', count: '1', costLabel: 'التكلفة', cost: '100', costIndex: 2 },
});

describe('monthSection', () => {
  it('draws one table, with the month band as a repeated header row', () => {
    expect(section).toHaveLength(1);
    const table = (section[0] as { table: Record<string, unknown> }).table;
    expect(table['headerRows']).toBe(2);
    const body = table['body'] as Record<string, unknown>[][];
    expect(body[0]?.[0]).toMatchObject({ colSpan: 3, fillColor: PDF.ink });
  });
});
