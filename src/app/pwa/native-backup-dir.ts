import type { BackupDirectoryHandle } from './auto-backup';

type FilesystemModule = Pick<
  typeof import('@capacitor/filesystem'),
  'Directory' | 'Encoding' | 'Filesystem'
>;

const FOLDER = 'DriveLog';

/**
 * Documents/DriveLog on the phone, behind the same interface as a folder picked in
 * the browser. It is public storage on purpose: it survives removing the app.
 */
export class NativeBackupDir implements BackupDirectoryHandle {
  readonly name = `Documents/${FOLDER}`;

  constructor(
    private readonly load: () => Promise<FilesystemModule> = () => import('@capacitor/filesystem'),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getFileHandle(name: string): Promise<FileSystemFileHandle> {
    const { Directory, Encoding, Filesystem } = await this.load();
    const directory = Directory.Documents;
    const now = this.now;
    let written = name;
    let text = '';
    const save = (as: string) =>
      Filesystem.writeFile({
        path: `${FOLDER}/${as}`,
        directory,
        data: text,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    const handle = {
      get name() {
        return written;
      },
      createWritable: async () => ({
        write: async (data: string) => {
          text = data;
        },
        close: async () => {
          try {
            await save(written);
          } catch {
            // Android 11 and newer never let a reinstalled app replace the files its
            // earlier install wrote, so today's copy goes next to the old one.
            written = withTime(name, now());
            await save(written);
          }
        },
      }),
      getFile: () => Filesystem.stat({ path: `${FOLDER}/${written}`, directory }),
    };
    return handle as unknown as FileSystemFileHandle;
  }

  async removeEntry(name: string): Promise<void> {
    const { Directory, Filesystem } = await this.load();
    await Filesystem.deleteFile({ path: `${FOLDER}/${name}`, directory: Directory.Documents });
  }

  async *values(): AsyncIterableIterator<FileSystemFileHandle> {
    const { Directory, Filesystem } = await this.load();
    const { files } = await Filesystem.readdir({ path: FOLDER, directory: Directory.Documents });
    for (const file of files) {
      if (file.type === 'file') {
        yield { name: file.name } as FileSystemFileHandle;
      }
    }
  }

  async queryPermission(): Promise<PermissionState> {
    const { Filesystem } = await this.load();
    return toState((await Filesystem.checkPermissions()).publicStorage);
  }

  /** Android 11 and newer grant it without asking. */
  async requestPermission(): Promise<PermissionState> {
    const { Filesystem } = await this.load();
    return toState((await Filesystem.requestPermissions()).publicStorage);
  }
}

function toState(state: string): PermissionState {
  return state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'prompt';
}

/** drivelog-backup-2026-12-27.json → drivelog-backup-2026-12-27-143005.json */
function withTime(name: string, at: Date): string {
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join('');
  const dot = name.indexOf('.');
  return `${name.slice(0, dot)}-${time}${name.slice(dot)}`;
}
