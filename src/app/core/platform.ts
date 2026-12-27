/**
 * The one question every native branch asks. Capacitor puts a global in the page
 * before any script runs, so this needs no import and costs the web build nothing.
 */
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

export function isNative(): boolean {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform();
}
