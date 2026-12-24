import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Db } from '../../data/db';
import type { Settings } from '../../domain/models';
import { en, type MsgKey } from '../../i18n/en';
import { I18n } from '../../i18n/i18n';
import { AssistantPage } from './assistant';

const settings = signal<Partial<Settings>>({});
const updateSettings = vi.fn(async (patch: Partial<Settings>) => {
  settings.update((now) => ({ ...now, ...patch }));
});
const stamp = '2026-01-01T00:00:00.000Z';
const car = {
  id: 'c1',
  nickname: 'Car',
  currentOdometer: 1000,
  initialOdometer: 0,
  createdAt: stamp,
  updatedAt: stamp,
};

function setup() {
  const fixture = TestBed.createComponent(AssistantPage);
  fixture.detectChanges();
  const page = fixture.componentInstance;
  const faq = vi.spyOn(page, 'sendFaq').mockResolvedValue();
  const typed = vi.spyOn(page, 'sendTyped').mockResolvedValue();
  const type = (text: string) => {
    page.query.set(text);
    page.menuOpen.set(true);
    fixture.detectChanges();
  };
  return { fixture, page, faq, typed, type };
}

describe('AssistantPage', () => {
  beforeEach(() => {
    settings.set({ language: 'en', currency: 'EGP' });
    updateSettings.mockClear();
    const empty = () => [];
    TestBed.configureTestingModule({
      imports: [AssistantPage],
      providers: [
        provideRouter([]),
        {
          provide: Db,
          useValue: {
            car: () => car,
            cars: () => [car],
            settings,
            updateSettings,
            snapshotCurrency: () => 'EGP',
            fillUps: empty,
            maintenance: empty,
            breakdowns: empty,
            otherExpenses: empty,
            expensePeriods: empty,
            catalog: empty,
            parts: empty,
            partOverrides: empty,
            vehicleDocuments: empty,
            chargeSessions: empty,
            healthNotificationState: empty,
          },
        },
        {
          provide: I18n,
          useValue: {
            t: (key: MsgKey) => en[key] ?? key,
            language: () => 'en' as const,
            formatNumber: String,
          },
        },
      ],
    });
  });

  it('asks a full question as written, even when a ready question shares its topic', () => {
    const { fixture, page, faq, typed, type } = setup();
    type('what did the car cost me this month');
    expect(page.menuGroups().length).toBeGreaterThan(0);
    expect(fixture.nativeElement.querySelector('.ask-send')).toBeTruthy();
    page.onEnter();
    expect(typed).toHaveBeenCalledOnce();
    expect(faq).not.toHaveBeenCalled();
  });

  it('still completes a few letters to the ready question', () => {
    const { page, faq, typed, type } = setup();
    type('this mon');
    page.onEnter();
    expect(faq.mock.calls[0]?.[0].key).toBe('assistant.faq.period');
    expect(typed).not.toHaveBeenCalled();
  });

  it('stays off, saying what would be sent, until the user turns it on', async () => {
    const { fixture, page } = setup();
    const root: HTMLElement = fixture.nativeElement;
    expect(page.online()).toBe(false);
    expect(root.textContent).toContain(en['assistant.whenOn']);
    root.querySelector<HTMLButtonElement>('.assistant__turn-on')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(updateSettings).toHaveBeenCalledWith({ assistantOptIn: true });
    expect(page.online()).toBe(true);
    expect(root.querySelector('.assistant__turn-on')).toBeNull();
  });
});
