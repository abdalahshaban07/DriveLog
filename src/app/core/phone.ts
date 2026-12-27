import { registerPlugin } from '@capacitor/core';

export interface PriceWatchConfig {
  enabled: boolean;
  urls: readonly string[];
  country: string;
  currency: string;
  /** BCP 47 tag, so the phone writes money the way the app does. */
  locale: string;
  title: string;
  /** Holds {grade}, {to} and {from}. */
  line: string;
  grades: Record<string, string>;
  /** The prices the app has already shown. */
  prices: Record<string, number>;
}

/** android/app/src/main/java/.../PhonePlugin.java. Import it lazily: Android only. */
export interface PhonePlugin {
  openAppSettings(): Promise<void>;
  /** Installed by Google Play, which also brings its updates. */
  fromStore(): Promise<{ fromStore: boolean }>;
  /** Status and navigation bar: `color` behind them, light icons on a dark page. */
  paintBars(options: { color: string; dark: boolean }): Promise<void>;
  /** Once a day, with the app closed, look for a new official price. */
  watchPrices(config: PriceWatchConfig): Promise<void>;
  /** Prices the daily check already told the user about. */
  toldPrices(): Promise<{ prices: Record<string, number> }>;
}

export const Phone = registerPlugin<PhonePlugin>('Phone');
