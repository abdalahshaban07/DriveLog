import { describe, expect, it } from 'vitest';
import { MORE_SECTIONS } from '../features/more/more';
import { navSection } from './nav-section';

describe('navSection', () => {
  it('keeps More lit on every page listed under More', () => {
    for (const item of MORE_SECTIONS.flatMap((section) => section.items)) {
      expect(navSection(item.route), item.route).toBe('more');
    }
    expect(navSection('/health/sys-engine-oil')).toBe('more');
  });

  it('maps the main tabs and their sub-pages', () => {
    expect(navSection('/')).toBe('home');
    expect(navSection('/?view=charts')).toBe('home');
    expect(navSection('/upcoming')).toBe('home');
    expect(navSection('/fill-up?edit=1')).toBe('fuel');
    expect(navSection('/history/fill-ups')).toBe('fuel');
    expect(navSection('/history/maintenance')).toBe('maintenance');
  });
});
