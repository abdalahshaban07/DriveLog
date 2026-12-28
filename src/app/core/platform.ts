/**
 * The one question every native branch asks. Capacitor puts a global in the page
 * before any script runs, so this needs no import and costs the web build nothing.
 */
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

/**
 * Capacitor can send the answer to a page's first call to the page that was there before
 * a reload, and the app would then wait for ever. This message needs no answer, so every
 * real call comes second. Remove once https://github.com/ionic-team/capacitor/issues/8616
 * is fixed in the version used here. Does nothing in a browser.
 */
export function greetBridge(): void {
  (
    globalThis as { androidBridge?: { postMessage(message: string): void } }
  ).androidBridge?.postMessage('{"type":"hello"}');
}

export function isNative(): boolean {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform();
}
