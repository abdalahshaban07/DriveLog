import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Db } from '../../data/db';
import { I18n } from '../../i18n/i18n';
import { MorePage, MORE_SECTIONS, moreIconPaths } from './more';

const i18nStub = {
  t: (k: string) => k,
  language: () => 'en' as const,
  formatNumber: (n: number) => String(n),
};

const db = {
  car: () => null,
  settings: () => ({ currency: 'EGP', occasionsOff: ['line'] }),
  vehicleDocuments: () => [],
  fillUps: () => [],
  maintenance: () => [],
  breakdowns: () => [],
  catalog: () => [],
  preTripChecks: () => [],
  parts: () => [],
  partOverrides: () => [],
  chargeSessions: () => [],
};

describe('MorePage', () => {
  it('fits its places in three rows of three and a short list', async () => {
    await TestBed.configureTestingModule({
      imports: [MorePage],
      providers: [
        provideRouter([]),
        { provide: I18n, useValue: i18nStub },
        { provide: Db, useValue: db },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MorePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    // Said while there are no records for a line of their own.
    expect(el.textContent).toContain('more.lead');
    expect(el.textContent).not.toContain('more.whatsNew');
    expect([...el.querySelectorAll('.tiles')].map((x) => x.querySelectorAll('a.line').length)).toEqual([3, 3, 3]);
    expect([...el.querySelectorAll('.list a.line')].map((x) => x.getAttribute('href'))).toEqual([
      '/settings',
      '/help',
      '/contact',
    ]);
    expect(el.querySelectorAll('.mark svg').length).toBe(12);
    expect(el.querySelector('a[href="/history/fill-ups"]')).toBeNull();
    expect(MORE_SECTIONS.map((s) => s.headingKey)).toEqual([
      'more.group.car',
      'more.group.logs',
      'more.group.tools',
      'more.group.app',
    ]);
    for (const section of MORE_SECTIONS) {
      for (const item of section.items) {
        expect(moreIconPaths(item.icon).length).toBeGreaterThan(0);
      }
    }
  });
});
