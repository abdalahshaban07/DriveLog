import { Injectable, InjectionToken, computed, inject } from '@angular/core';
import { Db } from '../data/db';
import { encryptBackup } from '../domain/backup-crypto';
import { downloadFile } from '../domain/export-history';
import { isNative } from '../core/platform';
import {
  BACKUP_KEEP,
  BACKUP_KEEP_DAILY,
  backupFileName,
  isBackupOverdue,
  isDailyDue,
  isWeeklyDue,
  pruneBackupNames,
} from '../domain/backup-schedule';
import { I18n } from '../i18n/i18n';
import { NativeBackupDir } from './native-backup-dir';
import { Notify } from './notify';

/** File System Access surface we use; lib.dom omits the permission methods. */
export interface BackupDirectoryHandle {
  readonly name: string;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandle>;
  removeEntry(name: string): Promise<void>;
  values(): AsyncIterableIterator<FileSystemFileHandle>;
  queryPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
}

export type DirectoryPicker = () => Promise<BackupDirectoryHandle | null>;

/** Seam for tests and browsers without showDirectoryPicker. */
export const DIRECTORY_PICKER = new InjectionToken<DirectoryPicker | null>(
  'DIRECTORY_PICKER',
  {
    providedIn: 'root',
    factory: () => {
      const w = globalThis as unknown as {
        showDirectoryPicker?: (options?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<BackupDirectoryHandle>;
      };
      return typeof w.showDirectoryPicker === 'function'
        ? () => w.showDirectoryPicker!({ mode: 'readwrite' })
        : null;
    },
  },
);

/** The phone app's own folder. It needs no picker, so copies are daily and automatic. */
export const NATIVE_BACKUP_DIR = new InjectionToken<BackupDirectoryHandle | null>(
  'NATIVE_BACKUP_DIR',
  { providedIn: 'root', factory: () => (isNative() ? new NativeBackupDir() : null) },
);

/** Weekly folder backup; falls back to a reminder when write access needs a gesture. */
@Injectable({ providedIn: 'root' })
export class AutoBackup {
  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);
  private readonly notify = inject(Notify);
  private readonly picker = inject(DIRECTORY_PICKER);
  private readonly nativeDir = inject(NATIVE_BACKUP_DIR);
  private inFlight: Promise<boolean> | null = null;

  /** The folder is fixed and written daily: nothing to choose and nothing to unlink. */
  readonly automatic = this.nativeDir !== null;
  readonly supported = computed(() => this.automatic || this.picker !== null);
  readonly state = this.db.backupState;
  readonly connected = computed(() => this.automatic || this.state()?.directoryHandle != null);
  readonly folderName = computed(() => this.nativeDir?.name ?? this.state()?.directoryName);
  readonly passphraseSet = computed(() => Boolean(this.state()?.passphrase));
  /** Folder linked and the weekly copy is due; drives in-app overdue warnings. */
  readonly overdue = computed(() => {
    const state = this.state();
    const now = new Date();
    // A linked folder that never produced a copy is a failure worth surfacing at
    // once; without a folder (manual exports only) a fresh install gets a grace
    // period first.
    return state?.directoryHandle != null && !this.automatic
      ? isWeeklyDue(state.lastBackupAt, now)
      : isBackupOverdue(state?.lastBackupAt, state?.firstRunAt, now);
  });

  /** Link a user-picked folder, then write the first copy immediately. */
  async chooseFolder(): Promise<boolean> {
    if (!this.picker) {
      return false;
    }
    let handle: BackupDirectoryHandle | null;
    try {
      handle = await this.picker();
    } catch {
      return false; // user closed the picker
    }
    if (!handle) {
      return false;
    }
    try {
      await this.db.updateBackupState({
        directoryHandle: handle as unknown as FileSystemDirectoryHandle,
        directoryName: handle.name,
        lastReminderAt: undefined,
      });
      return await this.backUpNow();
    } catch {
      return false;
    }
  }

  /** Boot path: write when due and already granted, else nudge at most weekly. */
  async check(): Promise<void> {
    if (this.nativeDir) {
      await this.checkDaily(this.nativeDir);
      return;
    }
    const dir = this.dir();
    if (!dir) {
      await this.remindIfDue();
      return;
    }
    const now = new Date();
    let perm: PermissionState;
    try {
      perm = await dir.queryPermission({ mode: 'readwrite' });
    } catch {
      return; // folder removed or handle revoked
    }
    if (perm === 'granted') {
      if (isWeeklyDue(this.state()?.lastBackupAt, now)) {
        await this.backUpNow();
      }
      return;
    }
    // Write access needs a gesture.
    await this.remindIfDue();
  }

  /** First open of each day. An empty app has nothing to copy over a good backup. */
  private async checkDaily(dir: BackupDirectoryHandle): Promise<void> {
    if (!this.db.car() || !isDailyDue(this.state()?.lastBackupAt, new Date())) {
      return;
    }
    try {
      // Android 10 and older ask once; later versions never do.
      if ((await dir.queryPermission()) === 'prompt') {
        await dir.requestPermission();
      }
    } catch {
      return;
    }
    if (!(await this.backUpNow())) {
      await this.remindIfDue();
    }
  }

  /** Weekly nudge, counted only when it actually reached the user. */
  private async remindIfDue(): Promise<void> {
    const now = new Date();
    if (!this.overdue() || !isWeeklyDue(this.state()?.lastReminderAt, now)) {
      return;
    }
    const shown = await this.notify.showGeneric(
      this.i18n.t('backup.reminderTitle'),
      this.i18n.t('backup.reminderBody'),
      'drivelog-backup',
    );
    if (shown) {
      await this.db.updateBackupState({ lastReminderAt: now.toISOString() });
    }
  }

  /**
   * Write one dated copy and prune old ones. False when access is missing.
   * Boot, visibility change and the settings button can overlap; a second writer
   * on the same dated file would interleave and leave it half-written.
   */
  backUpNow(): Promise<boolean> {
    this.inFlight ??= this.writeCopy().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** Count a downloaded export as a backup so the nudge stays honest. */
  async noteManualExport(): Promise<void> {
    const at = new Date().toISOString();
    // On the phone the daily copy runs on its own clock; this one left the phone.
    await this.db.updateBackupState(this.automatic ? { lastSharedAt: at } : { lastBackupAt: at });
  }

  /** The weekly reminder's one tap: a fresh copy straight into the share sheet. */
  async sendCopy(): Promise<boolean> {
    const { payload, encrypted } = await this.copy();
    const file = new File([payload], backupFileName(new Date(), encrypted), {
      type: 'application/json',
    });
    if (!(await downloadFile(file))) {
      return false;
    }
    await this.noteManualExport();
    return true;
  }

  /** What is on the phone now, next to the daily copies, before an import changes it. */
  async backUpBeforeImport(): Promise<boolean> {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    return this.writeCopy(`${time}-before-import`);
  }

  private async copy(): Promise<{ payload: string; encrypted: boolean }> {
    const plain = JSON.stringify(this.db.exportBackup(), null, 2);
    const passphrase = this.state()?.passphrase;
    return passphrase
      ? { payload: JSON.stringify(await encryptBackup(plain, passphrase), null, 2), encrypted: true }
      : { payload: plain, encrypted: false };
  }

  private async writeCopy(label = ''): Promise<boolean> {
    const dir = this.dir();
    if (!dir) {
      return false;
    }
    try {
      if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        return false;
      }
      const now = new Date();
      const { payload, encrypted } = await this.copy();
      const name = backupFileName(now, encrypted, label);
      const file = await dir.getFileHandle(name, { create: true });
      const writable = await file.createWritable();
      await writable.write(payload);
      await writable.close();
      if (!(await this.copyLanded(file, payload))) {
        // A short or empty file is worse than none: never leave it looking valid.
        try {
          await dir.removeEntry(file.name);
        } catch {
          // Locked or already gone; the next attempt overwrites the same day.
        }
        return false;
      }
      // Stamp before pruning: a locked old file must not fail a written backup.
      await this.db.updateBackupState({ lastBackupAt: now.toISOString() });
      await this.prune(dir);
      return true;
    } catch {
      return false;
    }
  }

  /** Read the copy back so a silently truncated write never counts as a backup. */
  private async copyLanded(
    file: FileSystemFileHandle,
    payload: string,
  ): Promise<boolean> {
    try {
      const written = await file.getFile();
      return written.size === new TextEncoder().encode(payload).byteLength;
    } catch {
      return true; // no size check on this browser; keep the copy it wrote
    }
  }

  /** Settings button: re-ask permission inside the click gesture, then write. */
  async grantAndBackUp(): Promise<boolean> {
    const dir = this.dir();
    if (!dir) {
      return false;
    }
    try {
      if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') {
        return false;
      }
    } catch {
      return false;
    }
    return this.backUpNow();
  }

  async setPassphrase(passphrase: string): Promise<void> {
    await this.db.updateBackupState({ passphrase: passphrase || undefined });
  }

  /** Unlink the folder; written files stay where they are. */
  async disconnect(): Promise<void> {
    await this.db.updateBackupState({
      directoryHandle: undefined,
      directoryName: undefined,
      lastBackupAt: undefined,
      lastReminderAt: undefined,
      passphrase: undefined,
    });
  }

  private dir(): BackupDirectoryHandle | null {
    const picked = this.state()?.directoryHandle as unknown as BackupDirectoryHandle | undefined;
    return this.nativeDir ?? picked ?? null;
  }

  private async prune(dir: BackupDirectoryHandle): Promise<void> {
    const names: string[] = [];
    for await (const entry of dir.values()) {
      names.push(entry.name);
    }
    const keep = this.automatic ? BACKUP_KEEP_DAILY : BACKUP_KEEP;
    for (const name of pruneBackupNames(names, keep)) {
      try {
        await dir.removeEntry(name);
      } catch {
        // Locked file or a same-named directory; retry on the next backup.
      }
    }
  }
}
