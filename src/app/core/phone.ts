import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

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

/** The home screen widget, word for word. */
export interface WidgetTexts {
  rtl: boolean;
  title: string;
  add: string;
  average: string;
  averageLabel: string;
  month: string;
  monthLabel: string;
  next: string;
}

/** android/app/src/main/java/.../PhonePlugin.java. Import it lazily: Android only. */
export interface PhonePlugin {
  openAppSettings(): Promise<void>;
  /** Installed by Google Play, which also brings its updates. */
  fromStore(): Promise<{ fromStore: boolean }>;
  /** Status and navigation bar: `color` behind them, light icons on a dark page. */
  paintBars(options: { color: string; dark: boolean }): Promise<void>;
  /** Android's dark mode, now and each time it changes with the app open. */
  nightMode(): Promise<{ on: boolean }>;
  addListener(
    event: 'nightMode',
    listener: (mode: { on: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  /** Once a day, with the app closed, look for a new official price. */
  watchPrices(config: PriceWatchConfig): Promise<void>;
  /** Without texts the widget asks to open the app. */
  showWidget(options: { texts?: WidgetTexts }): Promise<void>;
  /** Android asks the user where to put it. False when this home screen cannot be asked. */
  addWidget(): Promise<{ asked: boolean }>;
  /** Prices the daily check already told the user about. */
  toldPrices(): Promise<{ prices: Record<string, number> }>;
}

export const Phone = registerPlugin<PhonePlugin>('Phone');
