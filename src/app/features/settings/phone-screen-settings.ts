import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Phone } from '../../core/phone';
import {
  READER_MB,
  checkReader,
  readerDownload,
  readerFiles,
  readerIsHere,
} from '../../core/reader-files';
import { I18n } from '../../i18n/i18n';

/** Phone app only: the home screen, and the receipt reader that is downloaded on its own. */
@Component({
  selector: 'app-phone-screen-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './phone-screen-settings.html',
  styleUrl: './settings.scss',
})
export class PhoneScreenSettings {
  readonly i18n = inject(I18n);

  readonly noWidget = signal(false);
  readonly seasonIcon = signal(true);
  readonly reader = readerDownload;
  readonly readerIsHere = readerIsHere;
  readonly readerFailed = signal(false);
  readonly readerMb = READER_MB;
  readonly percent = computed(() =>
    this.i18n.formatNumber((readerDownload() ?? 0) / 100, { style: 'percent' }),
  );

  constructor() {
    void checkReader();
    void Phone.seasonIcon().then(({ on }) => this.seasonIcon.set(on));
  }

  async setSeasonIcon(event: Event): Promise<void> {
    const { checked } = event.target as HTMLInputElement;
    this.seasonIcon.set((await Phone.seasonIcon({ on: checked })).on);
  }

  async getReader(): Promise<void> {
    this.readerFailed.set(false);
    await readerFiles().catch(() => this.readerFailed.set(true));
  }

  async addWidget(): Promise<void> {
    this.noWidget.set(!(await Phone.addWidget()).asked);
  }
}
