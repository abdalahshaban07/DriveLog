import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NumericField, sanitizeDecimal } from './numeric-field';
import { I18n } from '../i18n/i18n';

describe('sanitizeDecimal', () => {
  it('drops letters and extra dots', () => {
    expect(sanitizeDecimal('gdfgdfg')).toBe('');
    expect(sanitizeDecimal('12a3.4.5')).toBe('123.45');
    expect(sanitizeDecimal('104500')).toBe('104500');
  });
});

describe('NumericField typing', () => {
  let language: 'ar' | 'en';

  async function make(value: string) {
    await TestBed.configureTestingModule({
      imports: [NumericField],
      providers: [
        { provide: I18n, useValue: { t: (k: string) => k, language: () => language } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(NumericField);
    fixture.componentRef.setInput('label', 'Liters');
    fixture.componentInstance.value.set(value);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    return { fixture, input };
  }

  it('shows Eastern digits at rest in Arabic and Latin digits while typing', async () => {
    language = 'ar';
    const { fixture, input } = await make('40');
    expect(input.value).toBe('٤٠');

    input.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(input.value).toBe('40');
  });

  it('swaps the digits at once on focus and keeps what was selected', async () => {
    language = 'ar';
    const { fixture, input } = await make('45540');
    document.body.append(fixture.nativeElement);
    input.setSelectionRange(0, 5);

    // No detectChanges: a swap that waits for the next render drops the selection, and the
    // typed number lands after the old one instead of replacing it.
    input.dispatchEvent(new Event('focus'));
    expect(input.value).toBe('45540');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);

    fixture.detectChanges();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
  });

  it('keeps Latin digits at rest in English', async () => {
    language = 'en';
    const { input } = await make('40');
    expect(input.value).toBe('40');
  });

  it('writes the new value and never leaves the old digits behind', async () => {
    language = 'ar';
    const { fixture, input } = await make('40');
    expect(input.value).toBe('٤٠');

    input.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    input.value = '45';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('45');

    // The browser can leave the caret text behind; blur must show the stored
    // value only, never the old digits glued to the new ones.
    input.value = '4540';
    input.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();
    expect(input.value).toBe('٤٥');
    expect(fixture.componentInstance.value()).toBe('45');
  });
});
