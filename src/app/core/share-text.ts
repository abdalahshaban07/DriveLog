import { isNative } from './platform';

/** The phone's share sheet, or the clipboard where there is none. Closing the sheet is fine too. */
export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  const title = text.split('\n')[0] ?? '';
  try {
    if (isNative()) {
      await (await import('./native-files')).shareText(title, text);
      return 'shared';
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'shared';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
