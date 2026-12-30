import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { signal } from '@angular/core';
import { FillUpPage } from './fill-up';
import { ODOMETER_OCR } from './odometer-scan-state';
import { VOICE_RECOGNITION, type VoiceResultEvent } from '../voice/voice-log-state';
import { Db } from '../../data/db';
import { I18n } from '../../i18n/i18n';
import { routes } from '../../app.routes';

describe('FillUpPage', () => {
  const fillUps = signal<
    {
      id: string;
      odometer: number;
      liters: number;
      cost: number;
      date: string;
      createdAt: string;
      updatedAt: string;
      unitPrice?: number;
      fuelGrade?: string;
      placeLabel?: string;
      distanceKm?: number;
    }[]
  >([]);
  const settings = signal({
    currency: 'EGP',
    language: 'en' as const,
    sampleMode: false as boolean | undefined,
    firstRealFillAt: undefined as string | undefined,
  });
  const saveFillUp = vi.fn(async () => {
    fillUps.update((list) => [
      ...list,
      {
        id: `f-${list.length + 1}`,
        odometer: 10100,
        liters: 40,
        cost: 500,
        date: '2026-09-11',
        createdAt: '2026-09-11T00:00:00.000Z',
        updatedAt: '2026-09-11T00:00:00.000Z',
        unitPrice: 12.5,
        fuelGrade: 'gasoline95',
      },
    ]);
  });
  const updateSettings = vi.fn(async (patch: Record<string, unknown>) => {
    settings.update((s) => ({ ...s, ...patch }));
  });
  const ocrMock = vi.fn<(image: Blob) => Promise<string>>(async () => 'ODO 10500 km');

  const makeFakeRec = () => ({
    lang: '',
    continuous: false,
    interimResults: false,
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
    onresult: null as ((e: VoiceResultEvent) => void) | null,
    onerror: null as ((e: { error: string }) => void) | null,
    onend: null as (() => void) | null,
  });
  let recs: ReturnType<typeof makeFakeRec>[] = [];
  const voiceFactory = vi.fn(() => {
    const r = makeFakeRec();
    recs.push(r);
    return r;
  });

  beforeEach(async () => {
    localStorage.clear();
    fillUps.set([]);
    recs = [];
    voiceFactory.mockClear();
    ocrMock.mockClear();
    ocrMock.mockResolvedValue('ODO 10500 km');
    settings.set({
      currency: 'EGP',
      language: 'en',
      sampleMode: false,
      firstRealFillAt: undefined,
    });
    saveFillUp.mockClear();
    updateSettings.mockClear();

    await TestBed.configureTestingModule({
      imports: [FillUpPage],
      providers: [
        provideRouter(routes),
        { provide: ODOMETER_OCR, useValue: ocrMock },
        { provide: VOICE_RECOGNITION, useValue: voiceFactory },
        {
          provide: Db,
          useValue: {
            car: () => ({
              id: 'c1',
              currentOdometer: 10000,
              initialOdometer: 10000,
              nickname: 'Test',
              tankCapacityLiters: 50,
            }),
            settings: () => settings(),
            fillUps: () => fillUps(),
            saveFillUp,
            updateSettings,
          },
        },
        {
          provide: I18n,
          useValue: {
            t: (k: string, p?: Record<string, string | number>) => {
              if (p) {
                return `${k}:${JSON.stringify(p)}`;
              }
              return k;
            },
            formatNumber: (n: number) => String(n),
            formatDate: (v: string) => v,
            formatUnit: (n: number, k: string) => `${n} ${k}`,
            formatMoney: (n: number, c: string) => `${n} ${c}`,
            language: () => 'en',
            dir: () => 'ltr',
          },
        },
      ],
    }).compileComponents();
  });

  it('asks for the tank size when the car has none', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [FillUpPage],
      providers: [
        provideRouter(routes),
        {
          provide: Db,
          useValue: {
            car: () => ({
              id: 'c1',
              currentOdometer: 10000,
              initialOdometer: 0,
              nickname: 'Test',
            }),
            settings: () => ({ currency: 'EGP', language: 'en' }),
            fillUps: () => [
              {
                id: 'f1',
                odometer: 9000,
                liters: 42,
                cost: 60,
                date: '2026-01-15',
                createdAt: '2026-01-15T00:00:00.000Z',
                updatedAt: '2026-01-15T00:00:00.000Z',
              },
            ],
          },
        },
        {
          provide: I18n,
          useValue: {
            t: (k: string) => k,
            formatNumber: (n: number) => String(n),
            formatDate: (v: string) => v,
            formatUnit: (n: number, k: string) => `${n} ${k}`,
            formatMoney: (n: number, c: string) => `${n} ${c}`,
            language: () => 'en',
            dir: () => 'ltr',
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FillUpPage);
    fixture.detectChanges();
    expect(fixture.componentInstance.showTankHint()).toBe(true);
  });

  it('stays on fill-up with next-due banner after first real save', async () => {
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();

    page.distanceKm.set('100');
    page.liters.set('40');
    page.fuelGrade.set('custom');
    // Force unit price via last paid path: seed lastUnit by temporarily adding nothing —
    // custom grade uses lastUnit; without history pickUnitPrice may be null.
    // Use gasoline95 with mocked prices via setting custom and last fill history empty.
    // Instead set fuelGrade custom and patch lastUnit by adding a prior fill with unitPrice
    // before save but that would make wasFirstReal false. So mock fuelPrices path:
    page.fuelPrices.set({
      country: 'EG',
      currency: 'EGP',
      gasoline92: 12,
      gasoline95: 13.5,
      diesel: 10,
      solar: 9,
      updatedAt: '2026-09-11',
    } as never);
    page.fuelGrade.set('gasoline95');
    page.date.set('2026-09-11');
    page.onDistanceChange();

    await page.save();
    fixture.detectChanges();

    expect(saveFillUp).toHaveBeenCalledOnce();
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ firstRealFillAt: expect.any(String) }),
    );
    expect(page.nextDueBanner()).toBe(true);
    expect(page.distanceKm()).toBe('');
    expect(page.liters()).toBe('');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  describe('what was really paid', () => {
    const board = { gasoline92: 20.75, gasoline95: 22.25, solar: 17.5 } as never;
    const lastYear = {
      id: 'f1',
      odometer: 10050,
      liters: 30,
      cost: 412.5,
      date: '2025-01-05',
      createdAt: '2025-01-05T00:00:00.000Z',
      updatedAt: '2025-01-05T00:00:00.000Z',
      unitPrice: 13.75,
      fuelGrade: 'gasoline92',
    };
    const saved = () => (saveFillUp.mock.calls as unknown as [Record<string, unknown>][]).at(-1)![0];

    it('keeps the cost of an old fill when only its note changes', async () => {
      fillUps.set([lastYear]);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const page = TestBed.createComponent(FillUpPage).componentInstance;
      page.load('f1');
      page.fuelPrices.set(board);
      page.note.set('new note');
      await page.save();
      expect(saved()).toMatchObject({ id: 'f1', cost: 412.5, unitPrice: 13.75, note: 'new note' });
    });

    it('works the price out for an old fill that has only its cost', async () => {
      fillUps.set([{ ...lastYear, liters: 7, cost: 100, unitPrice: undefined }]);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const page = TestBed.createComponent(FillUpPage).componentInstance;
      page.load('f1');
      page.fuelPrices.set(board);
      await page.save();
      expect(saved()).toMatchObject({ cost: 100 });
    });

    it('saves the amount exactly as typed, and opens it again the same way', async () => {
      fillUps.set([lastYear]);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const page = TestBed.createComponent(FillUpPage).componentInstance;
      page.fuelPrices.set({ gasoline92: 24 } as never);
      page.onAmount('500');
      page.distanceKm.set('250');
      expect(page.canSave()).toBe(true);
      await page.save();
      expect(saved()).toMatchObject({ liters: 20.83, cost: 500, unitPrice: 24 });

      fillUps.set([{ ...lastYear, id: 'f2', liters: 20.83, cost: 500, unitPrice: 24 }]);
      const again = TestBed.createComponent(FillUpPage).componentInstance;
      again.load('f2');
      expect([again.fill.amountText(), again.unitPrice()]).toEqual(['500', 24]);
      await again.save();
      expect(saved()).toMatchObject({ id: 'f2', liters: 20.83, cost: 500, unitPrice: 24 });
    });

    it('logs natural gas at its own price, and starts with gas the next time', async () => {
      fillUps.set([lastYear]);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const page = TestBed.createComponent(FillUpPage).componentInstance;
      page.fuelPrices.set(board);
      page.setLogMode('gas');
      page.distanceKm.set('100');
      page.onAmount('70');
      // The petrol price must not stand in for the gas one.
      expect(page.canSave()).toBe(false);
      page.gasPrice.set('7');
      await page.save();
      expect(saved()).toMatchObject({ fuelGrade: 'cng', liters: 10, cost: 70, unitPrice: 7 });

      fillUps.set([
        lastYear,
        { ...lastYear, id: 'g1', date: '2025-02-01', liters: 10, cost: 70, unitPrice: 7, fuelGrade: 'cng' },
      ]);
      localStorage.clear();
      const next = TestBed.createComponent(FillUpPage).componentInstance;
      expect([next.logMode(), next.gasPrice(), next.fuelGrade()]).toEqual(['gas', '7', 'gasoline92']);
    });

    it('takes the total of the receipt over the official price, until another grade is picked', () => {
      const page = TestBed.createComponent(FillUpPage).componentInstance;
      page.fuelPrices.set(board);
      page.fuelGrade.set('gasoline95');
      page.scan.onApply!({ liters: 20, unitPrice: null, total: 500 } as never);
      expect(page.unitPrice()).toBe(25);
      page.fuelGrade.set('gasoline92');
      page.onPriceChange('fuelGrade');
      expect(page.unitPrice()).toBe(20.75);
    });
  });

  it('navigates to /fuel on second fill save without banner', async () => {
    fillUps.set([
      {
        id: 'f1',
        odometer: 10050,
        liters: 30,
        cost: 400,
        date: '2026-09-01',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
        unitPrice: 12.5,
        fuelGrade: 'gasoline95',
      },
    ]);
    settings.set({
      currency: 'EGP',
      language: 'en',
      sampleMode: false,
      firstRealFillAt: '2026-09-01T00:00:00.000Z',
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();

    page.distanceKm.set('80');
    page.liters.set('35');
    page.fuelGrade.set('gasoline95');
    page.fuelPrices.set({
      country: 'EG',
      currency: 'EGP',
      gasoline92: 12,
      gasoline95: 13.5,
      diesel: 10,
      solar: 9,
      updatedAt: '2026-09-11',
    } as never);
    page.date.set('2026-09-11');
    page.onDistanceChange();

    await page.save();

    expect(saveFillUp).toHaveBeenCalledOnce();
    expect(page.nextDueBanner()).toBe(false);
    expect(navigateSpy).toHaveBeenCalledWith('/fuel');
  });

  it('shows the last reading and last fill details', () => {
    fillUps.set([
      {
        id: 'f1',
        odometer: 10050,
        liters: 30,
        cost: 400,
        date: '2026-09-01',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
        placeLabel: 'Shell',
        distanceKm: 50,
      },
    ]);
    const fixture = TestBed.createComponent(FillUpPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.capture__num')?.textContent).toContain('10000');
    const facts = root.querySelector('.capture__facts')?.textContent ?? '';
    expect(facts).toContain('2026-09-01');
    expect(facts).toContain('30');
    expect(facts).toContain('400');
    expect(facts).toContain('Shell');
    expect(root.querySelectorAll('.scan-tile')).toHaveLength(2);
  });

  it('scans an odometer photo into the distance field through review confirm', async () => {
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.odo-tile')).toHaveLength(2);

    const blob = new Blob(['photo'], { type: 'image/png' });
    const input = { files: [blob], value: '' } as unknown as HTMLInputElement;
    page.odoScan.onScanFile({ target: input } as unknown as Event);
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(page.odoScan.stage()).toBe('review');
    expect(page.odoScan.pick()).toBe('10500');
    expect(page.odoScan.derivedDistance()).toBe(500);
    const review = root.querySelector('app-odometer-review .odo-review');
    expect(review).toBeTruthy();
    expect(review?.textContent).toContain('500');

    page.odoScan.apply();
    fixture.detectChanges();
    expect(page.distanceKm()).toBe('500');
    expect(page.odoScan.applied()).toBe(true);
    expect(root.querySelector('app-odometer-review .odo-review')).toBeNull();
    expect(root.querySelector('.odo-scan__applied')).toBeTruthy();
  });

  it('writes a scanned odometer straight into the charge field', async () => {
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    page.setLogMode('charge');
    fixture.detectChanges();

    const blob = new Blob(['photo'], { type: 'image/png' });
    const input = { files: [blob], value: '' } as unknown as HTMLInputElement;
    page.odoScan.onScanFile({ target: input } as unknown as Event);
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(page.odoScan.derivedDistance()).toBeNull();
    page.odoScan.apply();
    fixture.detectChanges();
    expect(page.chargeOdo()).toBe('10500');
    expect(page.distanceKm()).toBe('');
  });

  it('shows the average a small top-up leaves, not the top-up alone', () => {
    fillUps.set(
      [1, 2, 3, 4, 5].map((n) => ({
        id: `f-${n}`,
        odometer: 10000 + n * 250,
        distanceKm: 250,
        liters: 35,
        cost: 700,
        date: `2026-09-0${n}`,
        createdAt: `2026-09-0${n}T00:00:00.000Z`,
        updatedAt: `2026-09-0${n}T00:00:00.000Z`,
      })),
    );
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    expect(page.liveEconomy()).toBeNull();
    page.distanceKm.set('250');
    page.liters.set('10');
    // (4 × 35 + 10) L over 1250 km. The top-up alone would read 4.
    expect(page.liveEconomy()).toBeCloseTo(12, 6);
    // Editing a fill swaps its own numbers in, up to where it sits in the log.
    page.editId.set('f-2');
    expect(page.liveEconomy()).toBeCloseTo(9, 6);
  });

  it('fills liters, distance, and grade from a confirmed voice utterance', () => {
    const fixture = TestBed.createComponent(FillUpPage);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(page.voice.supported()).toBe(true);
    expect(root.querySelector('app-voice-log .voice-mic')).toBeTruthy();

    page.voice.start();
    fixture.detectChanges();
    expect(page.voice.listening()).toBe(true);
    const rec = recs.at(-1)!;
    rec.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: '40 liters 500 km gasoline 95' } }],
    });
    rec.onend?.();
    fixture.detectChanges();

    expect(page.voice.stage()).toBe('review');
    expect(page.voice.parsed()).toEqual({ liters: 40, distanceKm: 500, fuelGrade: 'gasoline95' });
    expect(root.querySelector('app-voice-log .voice-review')).toBeTruthy();

    page.voice.confirm();
    fixture.detectChanges();
    expect(page.liters()).toBe('40');
    expect(page.distanceKm()).toBe('500');
    expect(page.fuelGrade()).toBe('gasoline95');
    expect(page.voice.stage()).toBe('idle');
    expect(root.querySelector('app-voice-log .voice-review')).toBeNull();
  });
});
