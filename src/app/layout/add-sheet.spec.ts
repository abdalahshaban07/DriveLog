import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18n } from '../i18n/i18n';
import { routes } from '../app.routes';
import { ADD_ITEMS, AddSheet } from './add-sheet';
import { NavFacts } from './nav-facts';

const calls: string[] = [];
const router = {
  url: '/',
  navigateByUrl: vi.fn(async (url: string) => calls.push(`leave ${url}`)),
  navigate: vi.fn(async (path: string[], extras: { queryParams: Record<string, string> }) =>
    calls.push(`go ${path[0]} ${JSON.stringify(extras.queryParams)}`),
  ),
};

async function tap(path: string): Promise<void> {
  const fixture = TestBed.createComponent(AddSheet);
  fixture.detectChanges();
  const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => dialog.removeAttribute('open');
  fixture.componentInstance.open();
  expect(dialog.hasAttribute('open')).toBe(true);
  const index = ADD_ITEMS.findIndex((item) => item.path === path);
  (fixture.nativeElement.querySelectorAll('.add-tile')[index] as HTMLButtonElement).click();
  await fixture.whenStable();
  expect(dialog.hasAttribute('open')).toBe(false);
}

describe('AddSheet', () => {
  beforeEach(() => {
    calls.length = 0;
    router.url = '/';
    TestBed.configureTestingModule({
      imports: [AddSheet],
      providers: [
        { provide: Router, useValue: router },
        { provide: I18n, useValue: { t: (key: string) => key } },
        {
          provide: NavFacts,
          useValue: { lastFill: () => 'last', nextService: () => 'oil', nextPaper: () => null },
        },
      ],
    });
  });

  it('only offers pages that exist', () => {
    const paths = (routes.flatMap((r) => [r, ...(r.children ?? [])])).map((r) => `/${r.path}`);
    for (const item of ADD_ITEMS) expect(paths).toContain(item.path);
  });

  it('says what is already saved under the name', () => {
    const fixture = TestBed.createComponent(AddSheet);
    fixture.detectChanges();
    const lines = [...fixture.nativeElement.querySelectorAll('.add-tile small')].map(
      (el) => (el as HTMLElement).textContent,
    );
    expect(lines).toEqual(['last', 'oil']);
  });

  it('closes and opens the form in one tap', async () => {
    await tap('/fill-up');
    expect(calls).toEqual(['go /fill-up {}']);
  });

  it('opens the document form itself, not just the vault', async () => {
    await tap('/vault');
    expect(calls).toEqual(['go /vault {"add":"1"}']);
  });

  it('gives a blank form when that page is already open on a correction', async () => {
    router.url = '/maintenance?id=old';
    await tap('/maintenance');
    expect(calls).toEqual(['leave /more', 'go /maintenance {"add":"1"}']);
  });
});
