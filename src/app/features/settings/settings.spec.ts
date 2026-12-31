import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../data/db';
import { AutoBackup } from '../../pwa/auto-backup';
import { InstallPwa } from '../../pwa/install-pwa';
import { Notify } from '../../pwa/notify';
import { PushSync } from '../../pwa/push-sync';
import { SettingsPage } from './settings';

const settings: Record<string, unknown> = {};
const car = { id: 'c', nickname: 'Corolla', plate: 'س ص ع ١٢٣', currentOdometer: 45540, tankCapacityLiters: 45 as number | undefined };
let overdue = false;

async function open(url: string): Promise<HTMLElement> {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'settings', component: SettingsPage },
        { path: 'settings/:section', component: SettingsPage },
      ]),
      {
        provide: Db,
        useValue: { settings: () => settings, car: () => car, hasCar: () => true, updateSettings: async () => {} },
      },
      { provide: Notify, useValue: { permission: () => 'default' } },
      { provide: PushSync, useValue: { isOn: () => false, available: () => false } },
      { provide: InstallPwa, useValue: { installed: () => true, canPrompt: () => false } },
      {
        provide: AutoBackup,
        useValue: {
          automatic: false,
          state: () => null,
          supported: () => false,
          connected: () => false,
          overdue: () => overdue,
        },
      },
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return harness.routeNativeElement as HTMLElement;
}

describe('SettingsPage', () => {
  beforeEach(() => {
    for (const key of Object.keys(settings)) delete settings[key];
    Object.assign(settings, { theme: 'dark', look: 'receipt', currency: 'EGP' });
    car.tankCapacityLiters = 45;
    overdue = false;
  });

  it('opens as a short menu that says how each part is set', async () => {
    const el = await open('/settings');
    const rows = [...el.querySelectorAll('a.line--menu')];
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/settings/car',
      '/settings/look',
      '/settings/reminders',
      '/settings/occasions',
      '/settings/assistant',
      '/settings/data',
    ]);
    // Nothing to fill in or switch until a part is opened.
    expect(el.querySelectorAll('input, app-select-field').length).toBe(0);
    expect(rows[0]!.textContent).toContain('س ص ع ١٢٣');
    expect(el.querySelector('.line__sub--warn')).toBeNull();
  });

  it('says what is missing on the menu itself', async () => {
    car.tankCapacityLiters = undefined;
    overdue = true;
    const el = await open('/settings');
    const warned = [...el.querySelectorAll('.line__sub--warn')].map((x) => x.closest('a')!.getAttribute('href'));
    expect(warned).toEqual(['/settings/car', '/settings/data']);
  });

  it('shows one part on its own page, and the menu for an address it does not know', async () => {
    const occasions = await open('/settings/occasions');
    expect(occasions.querySelectorAll('[id^="occasion-"]').length).toBe(7);
    expect(occasions.querySelector('#backup-import')).toBeNull();
    TestBed.resetTestingModule();
    expect((await open('/settings/nothing')).querySelector('a.line--menu')).toBeTruthy();
  });

  it('takes an odometer reminder made before there were parts to the odometer', async () => {
    await open('/settings#odometer');
    await new Promise((done) => setTimeout(done));
    expect(TestBed.inject(Router).url).toBe('/settings/car#odometer');
  });
});
