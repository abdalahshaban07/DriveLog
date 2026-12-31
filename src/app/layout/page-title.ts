import { signal } from '@angular/core';
import type { MsgKey } from '../i18n/en';

/**
 * One source of truth for `document.title`: the shell records the current route's
 * title key, and every place that writes the title (route change, language or
 * theme change) composes from it. Before this, each route kept the app name, so a
 * screen reader heard no page change on navigation.
 */
export const currentPageKey = signal<MsgKey | null>(null);

const ROUTES: readonly { path: string; key: MsgKey }[] = [
  { path: '/setup', key: 'setup.title' },
  { path: '/welcome', key: 'welcome.title' },
  { path: '/fuel', key: 'features.fuel.title' },
  { path: '/around', key: 'features.around.title' },
  { path: '/fill-up', key: 'fillUp.title' },
  { path: '/history/fill-ups', key: 'history.title' },
  { path: '/history/maintenance', key: 'history.maintTitle' },
  { path: '/maintenance', key: 'maint.title' },
  { path: '/health', key: 'features.health.title' },
  { path: '/budget', key: 'features.budget.title' },
  { path: '/parts/custom', key: 'features.health.title' },
  { path: '/breakdowns', key: 'features.breakdowns.title' },
  { path: '/other-expenses', key: 'features.expenses.title' },
  { path: '/vault', key: 'features.vault.title' },
  { path: '/upcoming', key: 'features.upcoming.title' },
  { path: '/pre-trip', key: 'features.preTrip.title' },
  { path: '/passport', key: 'features.passport.title' },
  { path: '/assistant', key: 'features.assistant.title' },
  { path: '/settings/features', key: 'settings.title' },
  { path: '/settings/car', key: 'settings.vehicleSection' },
  { path: '/settings/look', key: 'settings.lookSection' },
  { path: '/settings/reminders', key: 'settings.notifySection' },
  { path: '/settings/occasions', key: 'settings.occasions' },
  { path: '/settings/phone', key: 'settings.phoneScreen' },
  { path: '/settings/assistant', key: 'settings.assistantSection' },
  { path: '/settings/data', key: 'settings.dataSection' },
  { path: '/settings', key: 'settings.title' },
  { path: '/more', key: 'nav.more' },
];

/** Route → title key. Longest matching prefix wins, so `/health/:partId` follows `/health`. */
export function titleKeyForUrl(url: string): MsgKey {
  const path = (url || '/').split(/[?#]/)[0] || '/';
  if (path === '/' || path === '') {
    return 'features.home.title';
  }
  let best: { path: string; key: MsgKey } | null = null;
  for (const route of ROUTES) {
    const hit = path === route.path || path.startsWith(`${route.path}/`);
    if (hit && (!best || route.path.length > best.path.length)) {
      best = route;
    }
  }
  return best?.key ?? 'app.name';
}

/** `«الصفحة» · «اسم التطبيق»`, or just the app name when the route has no title. */
export function composeTitle(
  t: (key: MsgKey) => string,
  pageKey: MsgKey | null = currentPageKey(),
): string {
  const app = t('app.name');
  if (!pageKey || pageKey === 'app.name') {
    return app;
  }
  return `${t(pageKey)} · ${app}`;
}
