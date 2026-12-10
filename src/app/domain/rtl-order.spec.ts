import { describe, expect, it } from 'vitest';
import { toLogicalOrder } from './rtl-order';

/**
 * Pairs below are real reader output from CORU receipt crops
 * (huggingface.co/datasets/abdoelsayed/CORU): the left side is exactly what the
 * model returned, the right side is the line as a person reads it.
 */
describe('toLogicalOrder', () => {
  it('turns a reversed Arabic label line back into reading order', () => {
    expect(toLogicalOrder('يدراه لبد')).toBe('دبل هاردي');
  });

  it('keeps an Arabic-Indic number intact while it moves to the right end', () => {
    expect(toLogicalOrder('٥٣٠٦٢ ةبيرفلا لبق يلامجالا')).toBe('الاجمالي قبل الفريبة ٥٣٠٦٢');
    expect(toLogicalOrder('٤٠٫٥ رتل')).toBe('لتر ٤٠٫٥');
  });

  it('reverses a long receipt sentence', () => {
    expect(toLogicalOrder('لادبتسا نكي ام ءارشلا خيرات نم')).toBe('من تاريخ الشراء ما يكن استبدال');
    expect(toLogicalOrder('بتسالل ةافلاب ظافتحالا ءاجرب')).toBe('برجاء الاحتفاظ بالفاة للاستب');
  });

  it('keeps a Latin phrase together inside an Arabic line', () => {
    expect(toLogicalOrder('TAX INVOICE يلامجالا')).toBe('الاجمالي TAX INVOICE');
  });

  it('leaves a line with no Arabic letters untouched', () => {
    expect(toLogicalOrder('L 35.010 LITER')).toBe('L 35.010 LITER');
    expect(toLogicalOrder('MID:254940 1ID:25494001')).toBe('MID:254940 1ID:25494001');
    expect(toLogicalOrder('٥٣.٦٢')).toBe('٥٣.٦٢');
    expect(toLogicalOrder('')).toBe('');
  });
});
