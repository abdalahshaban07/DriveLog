import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { Db } from '../../data/db';
import { decryptBackup, isEncryptedBackup } from '../../domain/backup-crypto';
import type { BackupFile } from '../../domain/models';
import { I18n } from '../../i18n/i18n';
import { WhatsNew } from '../../pwa/whats-new';
import { TextField } from '../../ui/text-field';

/**
 * Phone app only: bring records back from a backup file before there is a car, or
 * when the saved records cannot be opened. Says what came back, so it can be
 * compared with the old phone or the web.
 */
@Component({
  selector: 'app-restore-backup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TextField],
  styleUrl: './restore-backup.scss',
  template: `
    @if (summary(); as text) {
      <p class="restore__done" role="status">{{ text }}</p>
      <button type="button" class="cta" (click)="opened.emit()">
        {{ i18n.t('restore.open') }}
      </button>
    } @else {
      <label class="restore__pick" [class.restore__pick--busy]="busy()">
        <strong>{{ i18n.t('restore.pick') }}</strong>
        <span class="line__sub">{{ i18n.t('restore.body') }}</span>
        <!-- No accept filter: Android greys out files whose type it cannot name. -->
        <input
          id="restore-file"
          class="restore__input"
          type="file"
          [disabled]="busy()"
          (change)="onFile($event)"
        />
      </label>
      @if (encrypted()) {
        <p class="line__sub">{{ i18n.t('backup.decryptHint') }}</p>
        <app-text-field
          [label]="i18n.t('backup.decryptPassphrase')"
          [value]="passphrase()"
          type="password"
          (valueChange)="passphrase.set($event)"
        />
        <button type="button" class="cta" [disabled]="busy()" (click)="decrypt()">
          {{ i18n.t('backup.decryptImport') }}
        </button>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    }
  `,
})
export class RestoreBackup {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);
  private readonly whatsNew = inject(WhatsNew);

  readonly opened = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly passphrase = signal('');
  readonly encrypted = signal<Parameters<typeof decryptBackup>[0] | null>(null);
  private readonly restored = signal(false);

  readonly summary = computed(() => {
    if (!this.restored()) {
      return '';
    }
    const fills = this.db.fillUps();
    const services = this.db.maintenance();
    const number = (n: number) => this.i18n.formatNumber(n, { maximumFractionDigits: 0 });
    return this.i18n.t('restore.done', {
      fills: number(fills.length),
      fuel: number(fills.reduce((sum, f) => sum + f.cost, 0)),
      services: number(services.length),
      cost: number(services.reduce((sum, m) => sum + (m.cost ?? 0), 0)),
      others: number(this.db.otherExpenses().length + this.db.breakdowns().length),
    });
  });

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.encrypted.set(null);
    await this.guard('backup.failed', async () => {
      const raw: unknown = JSON.parse(await file.text());
      if (isEncryptedBackup(raw)) {
        this.encrypted.set(raw);
        return;
      }
      await this.restore(this.db.validateBackup(raw));
    });
  }

  async decrypt(): Promise<void> {
    const file = this.encrypted();
    if (!file) {
      return;
    }
    await this.guard('backup.decryptWrong', async () => {
      const text = await decryptBackup(file, this.passphrase());
      await this.restore(this.db.validateBackup(JSON.parse(text)));
      this.encrypted.set(null);
    });
  }

  private async restore(backup: BackupFile): Promise<void> {
    if (this.db.error()) {
      await this.db.resetStorage();
    }
    await this.db.importReplace(backup);
    await this.i18n.setLanguage(this.db.settings().language);
    // Someone who moves in from the website or an older phone has nothing to catch up on.
    await this.whatsNew.load();
    await this.whatsNew.dismiss();
    this.restored.set(true);
  }

  private async guard(message: 'backup.failed' | 'backup.decryptWrong', run: () => Promise<void>) {
    this.error.set('');
    this.busy.set(true);
    try {
      await run();
    } catch (e) {
      console.error('restore failed', e);
      this.error.set(this.i18n.t(message));
    } finally {
      this.busy.set(false);
    }
  }
}
