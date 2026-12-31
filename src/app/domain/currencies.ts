/** Keep in sync with core DEFAULT_CURRENCY. Domain must not import app/. */
const DEFAULT_CURRENCY = 'EGP';

/** ponytail: no FX API/package; names from Intl. DisplayNames. Expand FALLBACK if a market is missing. */
const FALLBACK = [
  'EGP',
  'SAR',
  'AED',
  'QAR',
  'KWD',
  'BHD',
  'OMR',
  'JOD',
  'LBP',
  'IQD',
  'MAD',
  'TND',
  'DZD',
  'LYD',
  'SDG',
  'USD',
  'EUR',
  'GBP',
  'CHF',
  'TRY',
  'ILS',
  'PKR',
  'INR',
  'BDT',
  'CNY',
  'JPY',
  'KRW',
  'AUD',
  'CAD',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'BRL',
  'MXN',
  'ZAR',
  'NGN',
  'KES',
  'RUB',
] as const;

export type CurrencyOption = { value: string; label: string };

function intlCodes(): string[] {
  const intl = Intl as typeof Intl & {
    supportedValuesOf?(key: 'currency'): string[];
  };
  try {
    return intl.supportedValuesOf?.('currency')?.slice() ?? [];
  } catch {
    return [];
  }
}

export function validCurrency(code: string): string {
  const current = code.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(current) ? current : DEFAULT_CURRENCY;
}

/** Word that belongs in a sentence. Arabic EGP is جنيه, not the code. */
export function currencyWord(code: string, lang: 'en' | 'ar'): string {
  if (lang === 'ar' && code.trim().toUpperCase() === 'EGP') return 'جنيه';
  return code;
}

/**
 * A currency code starts with the code of its country, and a flag is that same code in other
 * letters. Empty for money no single country prints (XAF) and for countries that are gone.
 */
export function currencyFlag(code: string): string {
  if (!/^[A-Z]{3}$/.test(code) || /^(X|AN|BU|CS|DD|SU|TP|YD|YU|ZR)/.test(code)) return '';
  return String.fromCodePoint(...[...code.slice(0, 2)].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function currencyLabel(code: string, lang: 'en' | 'ar'): string {
  const flag = currencyFlag(code);
  const start = flag ? `${flag} ${code}` : code;
  try {
    const name = new Intl.DisplayNames([lang], { type: 'currency' }).of(code);
    return name && name !== code ? `${start} · ${name}` : start;
  } catch {
    return start;
  }
}

export function listCurrencyOptions(
  lang: 'en' | 'ar',
  selected = DEFAULT_CURRENCY,
): CurrencyOption[] {
  const fromIntl = intlCodes();
  const codes = new Set(fromIntl.length ? fromIntl : FALLBACK);
  const current = selected.trim().toUpperCase() || DEFAULT_CURRENCY;
  codes.add(current);
  codes.add(DEFAULT_CURRENCY);

  const list: CurrencyOption[] = [...codes]
    .filter((code) => /^[A-Z]{3}$/.test(code))
    .map((value) => ({ value, label: currencyLabel(value, lang) }));

  list.sort((a, b) => {
    if (a.value === DEFAULT_CURRENCY) {
      return -1;
    }
    if (b.value === DEFAULT_CURRENCY) {
      return 1;
    }
    return a.value.localeCompare(b.value);
  });
  return list;
}
