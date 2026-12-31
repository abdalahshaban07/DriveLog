import { describe, expect, it } from 'vitest';
import { composeTitle, titleKeyForUrl } from './page-title';
import type { MsgKey } from '../i18n/en';

const table: Partial<Record<MsgKey, string>> = {
  'app.name': 'سجل القيادة',
  'features.home.title': 'الرئيسية',
  'features.fuel.title': 'البنزين',
  'features.health.title': 'صحة العربية',
  'history.title': 'سجل التعبئات',
  'settings.title': 'الإعدادات',
  'nav.more': 'المزيد',
  'maint.title': 'صيانة',
};
const t = (key: MsgKey): string => table[key] ?? key;

describe('titleKeyForUrl', () => {
  it('names the home route', () => {
    expect(titleKeyForUrl('/')).toBe('features.home.title');
    expect(titleKeyForUrl('')).toBe('features.home.title');
  });

  it('names top-level routes', () => {
    expect(titleKeyForUrl('/fuel')).toBe('features.fuel.title');
    expect(titleKeyForUrl('/more')).toBe('nav.more');
    expect(titleKeyForUrl('/settings')).toBe('settings.title');
    expect(titleKeyForUrl('/settings/data')).toBe('settings.dataSection');
  });

  it('names nested routes by their own entry', () => {
    expect(titleKeyForUrl('/history/fill-ups')).toBe('history.title');
    expect(titleKeyForUrl('/health/sys-engine-oil')).toBe('features.health.title');
    expect(titleKeyForUrl('/settings/features')).toBe('settings.title');
  });

  it('ignores query strings and fragments', () => {
    expect(titleKeyForUrl('/maintenance?tab=due')).toBe('maint.title');
    expect(titleKeyForUrl('/fuel#top')).toBe('features.fuel.title');
  });

  it('falls back to the app name for unknown routes', () => {
    expect(titleKeyForUrl('/nope')).toBe('app.name');
  });
});

describe('composeTitle', () => {
  it('puts the page first and the app name last', () => {
    expect(composeTitle(t, 'features.fuel.title')).toBe('البنزين · سجل القيادة');
  });

  it('keeps only the app name when the route has no title', () => {
    expect(composeTitle(t, null)).toBe('سجل القيادة');
    expect(composeTitle(t, 'app.name')).toBe('سجل القيادة');
  });

  it('changes when the language changes', () => {
    const english = (key: MsgKey): string =>
      key === 'app.name' ? 'DriveLog' : key === 'features.fuel.title' ? 'Fuel' : key;
    expect(composeTitle(english, 'features.fuel.title')).toBe('Fuel · DriveLog');
  });
});
