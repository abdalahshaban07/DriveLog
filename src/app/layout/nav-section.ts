export type NavSection = 'home' | 'fuel' | 'maintenance' | 'more';

/** Bottom-nav tab that owns a page. Must agree with where the page's back button goes. */
export function navSection(url: string): NavSection {
  const path = url.split(/[?#]/)[0]!;
  if (/^\/(fuel|around|fill-up|history\/fill-ups)(\/|$)/.test(path)) return 'fuel';
  if (/^\/(maintenance|history\/maintenance)(\/|$)/.test(path)) return 'maintenance';
  if (path === '' || path === '/' || /^\/(upcoming|insights)(\/|$)/.test(path)) return 'home';
  return 'more';
}
