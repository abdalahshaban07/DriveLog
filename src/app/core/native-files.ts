import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** Android only. Import it lazily: the web build has no use for these plugins. */

const SHARE_DIR = 'share';

/** Opens Android's share sheet with the file. False when the user closed it. */
export async function shareFile(file: File): Promise<boolean> {
  // The receiving app may still be reading the last file, so it goes only now.
  await Filesystem.rmdir({ path: SHARE_DIR, directory: Directory.Cache, recursive: true }).catch(
    () => undefined,
  );
  const { uri } = await Filesystem.writeFile({
    path: `${SHARE_DIR}/${file.name}`,
    directory: Directory.Cache,
    data: await toBase64(file),
    recursive: true,
  });
  return openSheet({ files: [uri] });
}

export function shareText(title: string, text: string): Promise<boolean> {
  return openSheet({ title, text });
}

async function openSheet(options: Parameters<typeof Share.share>[0]): Promise<boolean> {
  try {
    await Share.share(options);
    return true;
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) {
      return false;
    }
    throw e;
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
