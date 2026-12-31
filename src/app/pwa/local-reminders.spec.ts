import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PriceWatchConfig } from '../core/phone';
import { Db } from '../data/db';
import { addDays, todayDateOnly } from '../domain/dues';
import type { Maintenance, Settings } from '../domain/models';
import type { PlannedReminder } from '../domain/reminder-plan';
import { en } from '../i18n/en';
import { I18n } from '../i18n/i18n';
import { AutoBackup } from './auto-backup';
import { LocalReminders, PHONE_ALARMS } from './local-reminders';
import { Notify } from './notify';
import { ReminderSource } from './reminder-source';

const NOW = new Date(2026, 4, 10, 12);
const day = (n: number) => addDays(todayDateOnly(NOW), n);

function setup(opts: {
  permission?: NotificationPermission;
  settings?: Partial<Settings>;
  odometer?: number;
  oil?: Partial<Maintenance>;
  fills?: { date: string; odometer: number }[];
  license?: string;
}) {
  const settings = signal({
    language: 'en',
    currency: 'EGP',
    remindersEnabled: true,
    ...opts.settings,
  } as Settings);
  const car = signal({
    id: 'c1',
    createdAt: new Date(2026, 2, 11).toISOString(),
    initialOdometer: 40_000,
    currentOdometer: opts.odometer ?? 45_000,
    licenseExpiry: opts.license,
  });
  const maintenance = signal(
    opts.oil
      ? [{ id: 'm1', carId: 'c1', type: 'oil', date: day(-30), odometer: 40_000, ...opts.oil }]
      : [],
  );
  const answers = { permission: opts.permission ?? 'granted' };
  const phone = {
    createChannels: vi.fn(async () => undefined),
    onTap: vi.fn(),
    showTest: vi.fn(async () => undefined),
    schedulePlan: vi.fn(async (_plan: readonly PlannedReminder[]) => undefined),
    watchPrices: vi.fn(async (_config: PriceWatchConfig) => undefined),
  };
  const notify = {
    permission: () => answers.permission,
    refresh: async () => undefined,
    requestPermission: vi.fn(async () => answers.permission),
  };
  const updateSettings = vi.fn(async (patch: Partial<Settings>) =>
    settings.update((s) => ({ ...s, ...patch })),
  );
  const none = () => [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: Db,
        useValue: {
          settings,
          car,
          maintenance,
          updateSettings,
          fillUps: () => opts.fills ?? [],
          breakdowns: none,
          otherExpenses: none,
          vehicleDocuments: none,
          fuelPriceHistory: () => [
            { id: 'EG:1', countryCode: 'EG', day: '2026-05-01', gasoline92: 20, diesel: null },
          ],
          catalog: none,
          parts: none,
          partOverrides: none,
          snapshotCurrency: () => 'EGP',
          backupState: () => null,
        },
      },
      { provide: Notify, useValue: notify },
      { provide: AutoBackup, useValue: {} },
      { provide: PHONE_ALARMS, useValue: phone },
      {
        provide: I18n,
        useValue: {
          language: () => 'en',
          formatNumber: (n: number) => n.toLocaleString('en-GB'),
          formatMoney: String,
          formatDate: String,
          t: (key: keyof typeof en, params: Record<string, unknown> = {}) =>
            Object.entries(params).reduce(
              (text, [k, v]) =>
                text.replaceAll(`{${k}}`, typeof v === 'number' ? v.toLocaleString('en-GB') : String(v)),
              en[key] as string,
            ),
        },
      },
    ],
  });
  const reminders = TestBed.inject(LocalReminders);
  const plan = async () => {
    await reminders.sync();
    return phone.schedulePlan.mock.lastCall?.[0] ?? [];
  };
  return { plan, phone, notify, settings, car, maintenance, answers, updateSettings, reminders };
}

describe('LocalReminders', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('drivelog.local.asked', 'true');
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('plans the licence for later and says how many days will be left then', async () => {
    const { plan } = setup({ license: day(40), settings: { reminderLimits: undefined } });
    const soon = (await plan()).find((r) => r.key.startsWith('license.soon'));
    expect(soon?.at).toEqual(new Date(2026, 5, 5, 9));
    expect(soon?.body).toContain('14 days left');
    expect(soon?.url).toBe('/vault');
  });

  it('tells about the km once, right after the reading, with real numbers', async () => {
    const { plan, car, phone } = setup({
      oil: { dueKm: 46_000 },
      settings: { occasionsOff: ['season'] },
    });
    expect((await plan()).filter((r) => r.channel === 'dues')).toEqual([]);
    car.update((c) => ({ ...c, currentOdometer: 45_600 }));
    const first = (await plan()).filter((r) => r.channel === 'dues');
    expect(first).toHaveLength(1);
    expect(first[0]!.at).toEqual(NOW);
    expect(first[0]!.body).toBe('Oil\n400 km left. The odometer reads 45,600 km.');
    vi.setSystemTime(NOW.getTime() + 5_000);
    expect((await plan()).filter((r) => r.channel === 'dues')).toEqual([]);
    expect(phone.schedulePlan.mock.calls.length).toBeGreaterThan(1);
  });

  it('tells once, 10 days before an Eid, about what is due around it', async () => {
    // Eid al-Adha is around 27 May 2026.
    const { plan, settings } = setup({ oil: { dueDate: '2026-05-29' } });
    const feast = async () => (await plan()).filter((r) => r.key.startsWith('feast'));
    const [told, ...more] = await feast();
    expect(more).toEqual([]);
    expect(told!.at).toEqual(new Date(2026, 4, 17, 9));
    expect(told!.title).toBe('DriveLog · Eid al-Adha is close');
    expect(told!.body).toBe(
      'Oil: due 2026-05-29. Eid al-Adha is around 2026-05-27, so get it done before the holiday.',
    );
    settings.update((s) => ({ ...s, occasionsOff: ['feast'] }));
    expect(await feast()).toEqual([]);
  });

  it('is quiet about an Eid with nothing due around it', async () => {
    const { plan } = setup({ oil: { dueDate: '2026-08-01' } });
    expect((await plan()).filter((r) => r.key.startsWith('feast'))).toEqual([]);
  });

  it('tells the whole year on 1 January instead of its last month', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    const fills = [
      { date: '2026-03-02', odometer: 45_100, cost: 900, liters: 40 },
      { date: '2026-12-10', odometer: 45_300, cost: 500, liters: 40 },
    ];
    const { plan, settings } = setup({ fills });
    const january = async () => (await plan()).filter((r) => r.channel === 'summary');
    const [year, ...more] = await january();
    expect(more).toEqual([]);
    expect(year!.at).toEqual(new Date(2027, 0, 1, 9));
    expect(year!.title).toBe('DriveLog · Your car’s year');
    expect(year!.body).toContain('1400 spent\n2 fill-ups\ndearest month 2026-03-01');
    settings.update((s) => ({ ...s, occasionsOff: ['year'] }));
    expect((await january())[0]!.body).toContain('500 spent');
  });

  it('asks for the odometer from the last real reading, never with a guess', async () => {
    const { plan } = setup({
      oil: { dueKm: 46_000 },
      odometer: 45_400,
      fills: [{ date: day(-1), odometer: 45_400 }],
    });
    const ask = (await plan()).filter((r) => r.channel === 'odometer');
    expect(ask).toHaveLength(4);
    expect(ask[0]!.url).toBe('/settings#odometer');
    expect(ask[0]!.body).toBe(
      'The last reading was 45,400 km, 3 days ago. It left 600 km until Oil.',
    );
  });

  it('does not touch the alarms when nothing changed, and plans again on a new start', async () => {
    const { plan, phone } = setup({ license: day(40) });
    await plan();
    await plan();
    expect(phone.schedulePlan).toHaveBeenCalledTimes(1);
  });

  it('cancels everything when reminders are off, then tells it when they are back', async () => {
    const { plan, settings } = setup({ license: day(20) });
    expect((await plan()).some((r) => r.key.startsWith('license.soon'))).toBe(true);
    settings.update((s) => ({ ...s, remindersEnabled: false }));
    expect(await plan()).toEqual([]);
    // Its day passed while everything was off, so it was never shown.
    vi.setSystemTime(new Date(2026, 4, 20, 12));
    settings.update((s) => ({ ...s, remindersEnabled: true }));
    expect((await plan()).some((r) => r.key.startsWith('license.soon'))).toBe(true);
  });

  it('asks Android once, when there is a car, and turns reminders on with a yes', async () => {
    localStorage.clear();
    const { plan, notify, updateSettings } = setup({ settings: { remindersEnabled: false } });
    await plan();
    await plan();
    expect(notify.requestPermission).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith({ remindersEnabled: true });
  });

  it('leaves reminders off after a no', async () => {
    localStorage.clear();
    const { plan, updateSettings } = setup({
      permission: 'denied',
      settings: { remindersEnabled: false },
    });
    expect(await plan()).toEqual([]);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('hands the daily check the prices the app has shown, for Egypt only', async () => {
    const { plan, phone, settings } = setup({});
    await plan();
    expect(phone.watchPrices.mock.lastCall![0]).toMatchObject({
      enabled: true,
      prices: { gasoline92: 20 },
    });
    settings.update((s) => ({ ...s, currency: 'EUR' }));
    await plan();
    expect(phone.watchPrices.mock.lastCall![0].enabled).toBe(false);
  });
});

describe('ReminderSource', () => {
  beforeEach(() => localStorage.clear());

  it('keeps maintenance quiet when it is turned off', () => {
    setup({ oil: { dueKm: 46_000 }, settings: { notifyMaintenance: false } });
    expect(TestBed.inject(ReminderSource).localDues()).toEqual([]);
  });

  it('joins the date and the km of one service into one item', () => {
    setup({ oil: { dueKm: 46_000, dueDate: '2026-09-01' } });
    expect(TestBed.inject(ReminderSource).localDues()).toEqual([
      { id: 'maint-m1', label: 'Oil', dueDate: '2026-09-01', dueKm: 46_000 },
    ]);
  });
});
