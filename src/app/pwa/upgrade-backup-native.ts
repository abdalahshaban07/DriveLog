import { Phone } from '../core/phone';
import { encryptBackup } from '../domain/backup-crypto';
import { backupFileName } from '../domain/backup-schedule';
import type { BackupFile, BackupState } from '../domain/models';
import type { BackupDirectoryHandle } from './auto-backup';
import { NativeBackupDir } from './native-backup-dir';

export async function backUpBeforeUpgrade(
  stored: BackupFile,
  state: BackupState | null,
  dir: BackupDirectoryHandle = new NativeBackupDir(),
  currentBuild: () => Promise<string> = async () => String((await Phone.pages()).build),
): Promise<string | undefined> {
  try {
    const build = await currentBuild();
    if (state?.appBuild === build || !stored.cars?.length) {
      return build;
    }
    if ((await dir.queryPermission()) !== 'granted') {
      return undefined;
    }
    const plain = JSON.stringify(stored, null, 2);
    const passphrase = state?.passphrase;
    const payload = passphrase
      ? JSON.stringify(await encryptBackup(plain, passphrase), null, 2)
      : plain;
    const name = backupFileName(new Date(), Boolean(passphrase), `before-${build}`);
    const file = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await file.write(payload);
    await file.close();
    return build;
  } catch (e) {
    // A missing copy must not keep the user out of the app.
    console.error('backup before upgrade failed', e);
    return undefined;
  }
}
