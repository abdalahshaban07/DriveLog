import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18n } from '../../i18n/i18n';
import { DonutChart } from './donut-chart';

describe('DonutChart', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DonutChart],
      providers: [{ provide: I18n, useValue: { formatNumber: (n: number) => String(n) } }],
    });
  });

  it('starts each slice where the last one ended, in its own color', () => {
    const fixture = TestBed.createComponent(DonutChart);
    fixture.componentRef.setInput('slices', [
      { label: '95', value: 61 },
      { label: '92', value: 29 },
      { label: 'Solar', value: 10 },
    ]);
    fixture.detectChanges();
    const segs = [...fixture.nativeElement.querySelectorAll('.donut-chart__seg')] as SVGElement[];
    expect(segs.map((seg) => Math.round(Number(seg.style.strokeDashoffset)))).toEqual([100, 39, 10]);
    expect(new Set(segs.map((seg) => seg.getAttribute('stroke'))).size).toBe(3);
  });
});
