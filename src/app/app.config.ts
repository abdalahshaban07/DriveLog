import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideAppInitializer,
  inject,
  isDevMode,
} from '@angular/core';
import { provideRouter, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';
import { provideDriveLogErrorHandler } from './core/error-handler';
import { isNative } from './core/platform';
import { Db } from './data/db';
import { I18n } from './i18n/i18n';
import { Notify } from './pwa/notify';
import { provideServiceWorker } from '@angular/service-worker';
import { requestPersistentStorage, storageManager } from './pwa/storage-persist';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideDriveLogErrorHandler(),
    provideRouter(
      routes,
      // Not for the first page: its parts would show above the start screen.
      withViewTransitions({ skipInitialTransition: true }),
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
    ),
    provideAppInitializer(async () => {
      // inject() only works before the first await.
      const db = inject(Db);
      const i18n = inject(I18n);
      const notify = inject(Notify);
      // Both are needed before the first render, so fetch the dictionaries while the
      // database opens instead of paying for one round trip and then the other.
      await Promise.all([db.init(), i18n.preload(), notify.refresh()]);
    }),
    // Local-only records: ask the browser not to evict them. Fire and forget.
    provideAppInitializer(() => {
      void requestPersistentStorage(storageManager());
    }),
    provideServiceWorker('drivelog-sw.js', {
      enabled: !isDevMode() && !isNative(),
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
