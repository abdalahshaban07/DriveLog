import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Db } from '../data/db';
import { backupFileName, isDailyDue, pruneBackupNames } from '../domain/backup-schedule';
import type { BackupFile, BackupState } from '../domain/models';
import { I18n } from '../i18n/i18n';
import { AutoBackup, NATIVE_BACKUP_DIR } from './auto-backup';
import { NativeBackupDir } from './native-backup-dir';
import { Notify } from './notify';
import { backUpBeforeUpgrade } from './upgrade-backup-native';

/** The phone's folder. `locked` names were written by an install that is gone. */
function fakeFs(opts: { locked?: string[]; permission?: string } = {}) {
  const files = new Map<string, string>();
  let permission = opts.permission ?? 'granted';
  const name = (path: string) => path.replace('DriveLog/', '');
  const Filesystem = {
    writeFile: vi.fn(async ({ path, data }: { path: string; data: string }) => {
      if (opts.locked?.includes(name(path))) throw new Error('EACCES');
      files.set(name(path), data);
      return { uri: `file:///${path}` };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => void files.delete(name(path))),
    readdir: async () => ({ files: [...files.keys()].map((n) => ({ name: n, type: 'file' })) }),
    stat: async ({ path }: { path: string }) => ({
      size: new TextEncoder().encode(files.get(name(path)) ?? '').byteLength,
    }),
    checkPermissions: async () => ({ publicStorage: permission }),
    requestPermissions: vi.fn(async () => ({ publicStorage: (permission = 'granted') })),
  };
  const dir = new NativeBackupDir(
    async () =>
      ({
        Filesystem,
        Directory: { Documents: 'DOCUMENTS' },
        Encoding: { UTF8: 'utf8' },
      }) as never,
    () => new Date(2026, 11, 27, 14, 30, 5),
  );
  return { dir, files, Filesystem };
}

describe('daily schedule', () => {
  it('is due once per local day', () => {
    const now = new Date(2026, 11, 27, 9, 0);
    expect(isDailyDue(undefined, now)).toBe(true);
    expect(isDailyDue('not a date', now)).toBe(true);
    expect(isDailyDue(new Date(2026, 11, 26, 23, 59).toISOString(), now)).toBe(true);
    expect(isDailyDue(new Date(2026, 11, 27, 0, 1).toISOString(), now)).toBe(false);
  });

  it('counts labelled and same-day copies when it keeps the newest', () => {
    const names = [
      backupFileName(new Date(2026, 11, 20), false),
      backupFileName(new Date(2026, 11, 21), true, 'before-12'),
      'drivelog-backup-2026-12-22-143005.json',
      'holiday.jpg',
    ];
    expect(names[1]).toBe('drivelog-backup-2026-12-21-before-12.json.enc');
    expect(pruneBackupNames(names, 2)).toEqual([names[0]]);
  });
});

describe('NativeBackupDir', () => {
  it('writes next to a file that an earlier install left behind', async () => {
    const { dir, files } = fakeFs({ locked: ['drivelog-backup-2026-12-27.json'] });
    const handle = await dir.getFileHandle('drivelog-backup-2026-12-27.json');
    const out = await handle.createWritable();
    await out.write('{"a":"ب"}');
    await out.close();
    expect([...files.keys()]).toEqual(['drivelog-backup-2026-12-27-143005.json']);
    expect(handle.name).toBe('drivelog-backup-2026-12-27-143005.json');
    expect((await handle.getFile()).size).toBe(new TextEncoder().encode('{"a":"ب"}').byteLength);
  });
});

describe('AutoBackup on the phone', () => {
  const state = signal<BackupState | null>(null);
  const car = signal<object | null>({ id: 'c' });
  const showGeneric = vi.fn(async () => true);

  function make(fs: ReturnType<typeof fakeFs>): AutoBackup {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: NATIVE_BACKUP_DIR, useValue: fs.dir },
        { provide: Notify, useValue: { showGeneric } },
        { provide: I18n, useValue: { t: (k: string) => k } },
        {
          provide: Db,
          useValue: {
            backupState: state,
            car,
            exportBackup: () => ({ version: 8, fillUps: [{ id: 'f' }] }),
            updateBackupState: async (patch: Partial<BackupState>) =>
              state.set({ ...(state() ?? {}), ...patch, id: 'backupState' }),
          },
        },
      ],
    });
    return TestBed.inject(AutoBackup);
  }

  beforeEach(() => {
    state.set({ id: 'backupState', firstRunAt: new Date().toISOString() });
    car.set({ id: 'c' });
    showGeneric.mockClear();
  });

  it('copies on the first open of the day only, and asks for nothing', async () => {
    const fs = fakeFs();
    const backup = make(fs);
    expect(backup.connected()).toBe(true);
    await backup.check();
    await backup.check();
    expect(fs.Filesystem.writeFile).toHaveBeenCalledTimes(1);
    expect(fs.Filesystem.requestPermissions).not.toHaveBeenCalled();
  });

  it('asks for storage once on Android 10 and older, then copies', async () => {
    const fs = fakeFs({ permission: 'prompt' });
    await make(fs).check();
    expect(fs.Filesystem.requestPermissions).toHaveBeenCalledTimes(1);
    expect(fs.files.size).toBe(1);
  });

  it('never writes an empty app over a good copy', async () => {
    const fs = fakeFs();
    car.set(null);
    await make(fs).check();
    expect(fs.files.size).toBe(0);
  });

  it('keeps seven days', async () => {
    const fs = fakeFs();
    for (let day = 1; day <= 9; day++) {
      fs.files.set(backupFileName(new Date(2026, 0, day), false), 'x');
    }
    await make(fs).check();
    expect(fs.files.size).toBe(7);
    expect(fs.files.has(backupFileName(new Date(2026, 0, 1), false))).toBe(false);
  });

  it('counts an export as sent out, so the daily copy still runs', async () => {
    const fs = fakeFs();
    const backup = make(fs);
    await backup.noteManualExport();
    expect(state()?.lastSharedAt).toBeTruthy();
    expect(state()?.lastBackupAt).toBeUndefined();
  });
});

describe('copy before an update', () => {
  const stored = { version: 8, cars: [{ id: 'c' }] } as unknown as BackupFile;
  const build = async () => '12';

  it('writes one copy when the build changes', async () => {
    const { dir, files } = fakeFs();
    const state = { id: 'backupState', appBuild: '11' };
    expect(await backUpBeforeUpgrade(stored, state, dir, build)).toBe('12');
    expect([...files.keys()][0]).toMatch(/-before-12\.json$/);
    expect(await backUpBeforeUpgrade(stored, { ...state, appBuild: '12' }, dir, build)).toBe('12');
    expect(files.size).toBe(1);
  });

  it('lets the app open when the copy cannot be written', async () => {
    const { dir, Filesystem } = fakeFs();
    Filesystem.writeFile.mockRejectedValue(new Error('disk full'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await backUpBeforeUpgrade(stored, null, dir, build)).toBeUndefined();
    log.mockRestore();
  });
});
