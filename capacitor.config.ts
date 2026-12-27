import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Permanent once the app is on Google Play.
  appId: 'io.github.abdalahshaban07.drivelog',
  appName: 'DriveLog',
  webDir: 'dist/native/browser',
  // Same ink as the HTML splash, so opening the app never flashes white.
  backgroundColor: '#1c1a17',
  server: {
    // Shown instead of an empty page when Android System WebView is too old.
    errorPath: 'webview-update.html',
  },
  android: {
    // First Chromium that Angular 22 supports (its Baseline date is 2026-05-07).
    minWebViewVersion: 119,
    // Only the emulator tests may attach to the page. A published build never sets this.
    webContentsDebuggingEnabled: process.env['DRIVELOG_E2E'] === '1',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_drivelog',
      iconColor: '#E8A317',
    },
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
