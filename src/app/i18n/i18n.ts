import { Injectable, computed, effect, signal } from '@angular/core';
import { isNative } from '../core/platform';
import { Db } from '../data/db';
import type { Theme } from '../domain/models';
import { DEFAULT_LOOK } from '../domain/models';
import type { MsgKey } from './en';
import { composeTitle } from '../layout/page-title';

type Table = Record<MsgKey, string>;

// Both dictionaries stay out of the initial chunk. The app initializer waits for
// the active one (I18n.preload) so no key ever renders before its text exists.
let arLoader: Promise<Table> | null = null;
function loadArTable(): Promise<Table> {
  arLoader ??= import('./ar').then((m) => m.ar);
  return arLoader;
}
let enLoader: Promise<Table> | null = null;
let enLoaded: Table | null = null;
function loadEnTable(): Promise<Table> {
  enLoader ??= import('./en').then((m) => (enLoaded = m.en));
  return enLoader;
}
/** Tests and the e2e harness hand over the English table synchronously. */
export function primeEnglishTable(table: Table): void {
  enLoaded = table;
  enLoader = Promise.resolve(table);
}

function systemPrefersDark(): boolean {
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function resolveTheme(theme: Theme, systemDark: boolean): Exclude<Theme, 'system'> {
  if (theme === 'system') {
    return systemDark ? 'dark' : 'light';
  }
  return theme;
}

function themeChrome(resolved: Exclude<Theme, 'system'>): {
  colorScheme: 'light' | 'dark';
  color: string;
} {
  switch (resolved) {
    case 'light':
      return { colorScheme: 'light', color: '#e8ecf1' };
    case 'dark':
      return { colorScheme: 'dark', color: '#0b0d10' };
    case 'contrast':
      return { colorScheme: 'dark', color: '#000000' };
    case 'dusk':
      return { colorScheme: 'dark', color: '#141820' };
    default: {
      const _never: never = resolved;
      return _never;
    }
  }
}

@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly lang = signal<'en' | 'ar'>('ar');
  private readonly systemDark = signal(systemPrefersDark());
  private readonly arTable = signal<Table | null>(null);
  private readonly enTable = signal<Table | null>(enLoaded);

  readonly language = this.lang.asReadonly();
  /** Colour and scheme of what surrounds the page: the browser's bar, or Android's own bars. */
  readonly chrome = computed(() =>
    themeChrome(resolveTheme(this.db.settings().theme, this.systemDark())),
  );
  /** A page with a colour of its own says so here, and what surrounds it follows. */
  readonly pageInk = signal<string | null>(null);
  private readonly native = isNative();
  readonly dir = computed(() => (this.lang() === 'ar' ? 'rtl' : 'ltr'));

  constructor(private readonly db: Db) {
    // Warm the lazy Arabic dictionary immediately; views that call t() re-render
    // via the arTable signal once it lands.
    loadArTable().then((table) => this.arTable.set(table)).catch(() => undefined);
    loadEnTable().then((table) => this.enTable.set(table)).catch(() => undefined);
    globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      this.systemDark.set(e.matches);
    });
    if (this.native) {
      void this.followPhone();
    }
    effect(() => {
      const settings = this.db.settings();
      this.lang.set(settings.language);
    });
    effect(() => {
      const pref = this.db.settings().theme;
      const look = this.db.settings().look ?? DEFAULT_LOOK;
      const chrome = this.chrome();
      const resolved = resolveTheme(pref, this.systemDark());
      const dir = this.dir();
      const root = document.documentElement;
      root.dir = dir;
      root.lang = this.lang();
      // 'system' leaves the choice to a media query, which the phone app cannot rely on.
      root.dataset['theme'] = pref === 'system' && !this.native ? 'system' : resolved;
      root.dataset['look'] = look;
      if (pref === 'system') {
        root.dataset['resolvedTheme'] = resolved;
      } else {
        delete root.dataset['resolvedTheme'];
      }
      root.style.colorScheme = chrome.colorScheme;
      document.title = composeTitle((k) => this.t(k));
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', this.pageInk() ?? chrome.color);
    });
  }

  private async followPhone(): Promise<void> {
    const { Phone } = await import('../core/phone');
    await Phone.addListener('nightMode', ({ on }) => this.systemDark.set(on));
    this.systemDark.set((await Phone.nightMode()).on);
  }

  t(key: MsgKey, params?: Record<string, string | number>): string {
    const en = this.enTable();
    const table = this.lang() === 'ar' ? (this.arTable() ?? en) : en;
    // A browser and an app keep things in different places. `key.app` says it for the app.
    const app = `${key}.app` as MsgKey;
    let text: string = (this.native && table?.[app]) || (table?.[key] ?? en?.[key] ?? key);
    const resolved = params ? this.formatParams(params) : undefined;
    if (resolved) {
      for (const [k, v] of Object.entries(resolved)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  }

  formatUnit(value: number, unitKey: MsgKey, fractionDigits?: number): string {
    const options: Intl.NumberFormatOptions = {};
    if (fractionDigits != null) {
      options.minimumFractionDigits = fractionDigits;
      options.maximumFractionDigits = fractionDigits;
    }
    const num = this.formatNumber(value, options);
    const unit = this.t(unitKey);
    if (unitKey === 'common.perLiter') {
      return `${num}${unit}`;
    }
    return `${num} ${unit}`;
  }

  private formatParams(params: Record<string, string | number>): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(params)) {
      if (k === 'l100' && typeof v === 'number') {
        out[k] = this.formatUnit(v, 'common.lPer100', 1);
      } else if (typeof v === 'number') {
        out[k] = this.formatNumber(v);
      } else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        out[k] = this.formatDate(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    const ar = this.lang() === 'ar';
    const locale = ar ? 'ar-EG-u-nu-arab' : 'en-GB';
    return new Intl.NumberFormat(locale, options).format(value);
  }

  formatMoney(
    value: number,
    currency: string,
    maximumFractionDigits = 0,
  ): string {
    const ar = this.lang() === 'ar';
    const locale = ar ? 'ar-EG-u-nu-arab' : 'en-GB';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        maximumFractionDigits,
      }).format(value);
    } catch {
      return `${this.formatNumber(value)} ${currency}`;
    }
  }

  formatDate(value: string | Date, options?: Intl.DateTimeFormatOptions): string {
    const locale = this.lang() === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB';
    const date = typeof value === 'string' ? new Date(`${value}T12:00:00`) : value;
    return new Intl.DateTimeFormat(locale, options).format(date);
  }

  /** Resolves once the dictionaries the first render needs have loaded. */
  async preload(): Promise<void> {
    const [en, ar] = await Promise.all([loadEnTable(), loadArTable()]);
    this.enTable.set(en);
    this.arTable.set(ar);
  }

  async setLanguage(language: 'en' | 'ar'): Promise<void> {
    if (language === 'ar') {
      // Flip to Arabic only once its dictionary has arrived.
      this.arTable.set(await loadArTable());
    }
    this.lang.set(language);
    await this.db.updateSettings({ language });
  }
}
