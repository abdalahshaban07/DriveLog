import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import { readerDownload } from '../../core/reader-files';
import { I18n } from '../../i18n/i18n';

/** What the first scan on a device waits for. Later scans never see it. */
@Component({
  selector: 'app-reader-load',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reader-load.html',
  styleUrl: './reader-load.scss',
})
export class ReaderLoad {
  readonly i18n = inject(I18n);
  readonly download = readerDownload;
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  readonly percent = computed(() =>
    this.i18n.formatNumber((this.download() ?? 0) / 100, { style: 'percent' }),
  );

  constructor() {
    // Under the scan button, where the save button would cover it.
    effect(() => this.box()?.nativeElement.scrollIntoView?.({ block: 'center' }));
  }
}
