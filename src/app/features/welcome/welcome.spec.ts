import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASES_URL } from '../../core/config';
import { setupGuard } from '../../core/guards/setup.guard';
import { Db } from '../../data/db';
import { I18n } from '../../i18n/i18n';
import { WhatsNew } from '../../pwa/whats-new';
import { WelcomePage } from './welcome';

const car = signal<object | null>(null);
const error = signal<string | null>(null);
const installSampleData = vi.fn(async () => undefined);
const setLanguage = vi.fn(async () => undefined);
const pageInk = signal<string | null>(null);

async function render(): Promise<HTMLElement> {
  const fixture = TestBed.createComponent(WelcomePage);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('WelcomePage', () => {
  beforeEach(() => {
    car.set(null);
    error.set(null);
    vi.clearAllMocks();
    // jsdom has no graphics, so the page prints the receipt instead of the 3D scene.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    TestBed.configureTestingModule({
      imports: [WelcomePage],
      providers: [
        provideRouter([]),
        { provide: Db, useValue: { ready: () => true, car, error, installSampleData } },
        {
          provide: I18n,
          useValue: {
            t: (key: string) => key,
            language: () => 'ar',
            pageInk,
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

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is where a visitor without a car lands', () => {
    const tree = TestBed.runInInjectionContext(() => setupGuard({} as never, {} as never));
    expect(String(tree)).toBe('/welcome');
  });

  it('is where the phone app opens too, unless its records are damaged', () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    const open = () =>
      String(TestBed.runInInjectionContext(() => setupGuard({} as never, {} as never)));
    expect(open()).toBe('/welcome');
    error.set('persist.initFailed');
    expect(open()).toBe('/setup');
  });

  it('colours what surrounds it, and gives the colour back when it closes', () => {
    const fixture = TestBed.createComponent(WelcomePage);
    expect(pageInk()).toBe('#1c1a17');
    fixture.destroy();
    expect(pageInk()).toBeNull();
  });

  it('shows the phone app the tour alone until there is a car', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    const el = await render();
    expect(el.querySelector('a.second')?.getAttribute('href')).toBe('/setup');
    expect(el.querySelector('#releases')).toBeNull();
    expect(el.querySelector('.foot')).toBeNull();
  });

  it('offers setup and a sample car to a new visitor', async () => {
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el = await render();
    expect(el.querySelector('.dock .cta')?.getAttribute('href')).toBe('/setup');
    (el.querySelector('button.second') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('/'));
    expect(installSampleData).toHaveBeenCalledTimes(1);
  });

  it('never offers the sample to someone with a car, as it would replace their records', async () => {
    car.set({ id: 'mine' });
    const el = await render();
    expect(el.querySelector('.dock .cta')?.getAttribute('href')).toBe('/');
    expect(el.querySelector('.second')).toBeNull();
  });

  it('adds the example receipt up correctly', async () => {
    const amounts = [...(await render()).querySelectorAll('.slip dd')].map((dd) => Number(dd.textContent));
    const [total, perKm] = amounts.slice(-2);
    expect(amounts.slice(0, -2).reduce((a, b) => a + b, 0)).toBe(total);
    expect(perKm).toBeCloseTo(total! / 640, 2);
  });

  it('switches to the other language', async () => {
    ((await render()).querySelector('.lang') as HTMLButtonElement).click();
    expect(setLanguage).toHaveBeenCalledWith('en');
  });

  it('lists the current release notes and links to every release', async () => {
    const el = await render();
    expect(el.querySelectorAll('#releases li').length).toBe(2);
    expect(el.querySelector('.releases__all')?.getAttribute('href')).toBe(RELEASES_URL);
  });
});
