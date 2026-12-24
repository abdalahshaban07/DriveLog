import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASES_URL } from '../../core/config';
import { setupGuard } from '../../core/guards/setup.guard';
import { Db } from '../../data/db';
import { I18n } from '../../i18n/i18n';
import { WhatsNew } from '../../pwa/whats-new';
import { WelcomePage } from './welcome';

const car = signal<object | null>(null);
const installSampleData = vi.fn(async () => undefined);
const setLanguage = vi.fn(async () => undefined);

function render(): HTMLElement {
  const fixture = TestBed.createComponent(WelcomePage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('WelcomePage', () => {
  beforeEach(() => {
    car.set(null);
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [WelcomePage],
      providers: [
        provideRouter([]),
        { provide: Db, useValue: { ready: () => true, car, installSampleData } },
        {
          provide: I18n,
          useValue: {
            t: (key: string) => key,
            language: () => 'ar',
            setLanguage,
            formatNumber: (n: number) => n.toFixed(2),
          },
        },
        {
          provide: WhatsNew,
          useValue: { cards: () => [{ title: 'Note A', body: 'a' }, { title: 'Note B', body: 'b' }] },
        },
      ],
    });
  });

  it('is where a visitor without a car lands', () => {
    const tree = TestBed.runInInjectionContext(() => setupGuard({} as never, {} as never));
    expect(String(tree)).toBe('/welcome');
  });

  it('offers setup and a sample car to a new visitor', async () => {
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el = render();
    expect(el.querySelector('.hero .cta')?.getAttribute('href')).toBe('/setup');
    (el.querySelector('.hero__sample') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('/'));
    expect(installSampleData).toHaveBeenCalledTimes(1);
  });

  it('never offers the sample to someone with a car, as it would replace their records', () => {
    car.set({ id: 'mine' });
    const el = render();
    expect(el.querySelector('.hero .cta')?.getAttribute('href')).toBe('/');
    expect(el.querySelector('.hero__sample')).toBeNull();
  });

  it('adds the example receipt up correctly', () => {
    const amounts = [...render().querySelectorAll('.slip dd')].map((dd) => Number(dd.textContent));
    const [total, perKm] = amounts.slice(-2);
    expect(amounts.slice(0, -2).reduce((a, b) => a + b, 0)).toBe(total);
    expect(perKm).toBeCloseTo(total! / 640, 2);
  });

  it('switches to the other language', () => {
    (render().querySelector('.lang') as HTMLButtonElement).click();
    expect(setLanguage).toHaveBeenCalledWith('en');
  });

  it('lists the current release notes and links to every release', () => {
    const el = render();
    expect(el.querySelectorAll('#releases li').length).toBe(2);
    expect(el.querySelector('.releases__all')?.getAttribute('href')).toBe(RELEASES_URL);
  });
});
