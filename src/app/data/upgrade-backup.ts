import { InjectionToken } from '@angular/core';
import { isNative } from '../core/platform';
import type { BackupFile, BackupState } from '../domain/models';

/**
 * Runs at start with the records exactly as stored, before anything migrates them.
 * Returns the build now running, or undefined when the copy could not be made.
 */
export type UpgradeBackup = (
  stored: BackupFile,
  state: BackupState | null,
) => Promise<string | undefined>;

/** The phone app keeps a copy per new version. The web has no folder to put it in. */
export const UPGRADE_BACKUP = new InjectionToken<UpgradeBackup | null>('UPGRADE_BACKUP', {
  providedIn: 'root',
  factory: () =>
    isNative()
      ? async (stored, state) => {
          const m = await import('../pwa/upgrade-backup-native');
          return m.backUpBeforeUpgrade(stored, state);
        }
      : null,
});
