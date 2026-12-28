const CACHE = 'drivelog-share-v1';
const KEY = 'shared-image';

export type SharedImage = {
  blob: Blob;
  objectUrl: string;
  filename: string;
};

/** Phone app: the same place the service worker of the website puts a shared photo. */
export async function keepSharedFillImage(blob: Blob, filename: string): Promise<void> {
  const cache = await caches.open(CACHE);
  await cache.put(
    KEY,
    new Response(blob, {
      headers: {
        'content-type': blob.type || 'image/jpeg',
        // A header holds plain letters only, and file names here are often Arabic.
        'x-filename': filename.replace(/[^\x20-\x7e]/g, '_'),
      },
    }),
  );
}

/** Read (and clear) an image posted via PWA share_target. */
export async function takeSharedFillImage(): Promise<SharedImage | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  try {
    const cache = await caches.open(CACHE);
    const res = await cache.match(KEY);
    if (!res) {
      return null;
    }
    await cache.delete(KEY);
    const blob = await res.blob();
    const filename = res.headers.get('x-filename') || 'shared.jpg';
    return {
      blob,
      objectUrl: URL.createObjectURL(blob),
      filename,
    };
  } catch {
    return null;
  }
}
