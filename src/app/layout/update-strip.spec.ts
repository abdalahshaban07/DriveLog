import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18n } from '../i18n/i18n';
import { AppUpdate, type UpdateStep } from '../pwa/app-update';
import { UpdateStrip } from './update-strip';

describe('UpdateStrip', () => {
  const step = signal<UpdateStep | null>(null);
  const progress = signal<number | null>(null);
  const update = { step, progress, openReady: vi.fn(), hide: vi.fn() };
  const view = () => {
    const fixture = TestBed.createComponent(UpdateStrip);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [UpdateStrip],
      providers: [
        { provide: AppUpdate, useValue: update },
        {
          provide: I18n,
          useValue: { t: (key: string) => key, formatNumber: (n: number) => `${n * 100}%` },
        },
      ],
    });
  });

  it('is not there without an update', () => {
    step.set(null);
    expect(view().textContent!.trim()).toBe('');
  });

  it('shows how much has come in', () => {
    step.set('downloading');
    progress.set(50);
    const el = view();
    expect(el.querySelector('.strip__percent')!.textContent).toBe('50%');
    const bar = el.querySelector('[role=progressbar]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(bar.querySelector('span')!.style.inlineSize).toBe('50%');
  });

  it('opens the new version, or waits, as the user says', () => {
    step.set('ready');
    const el = view();
    el.querySelector<HTMLButtonElement>('.strip__later')!.click();
    expect(update.hide).toHaveBeenCalledOnce();
    expect(update.openReady).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('.strip__go')!.click();
    expect(update.openReady).toHaveBeenCalledOnce();
  });
});
