import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18n } from '../i18n/i18n';
import { AppUpdate } from '../pwa/app-update';

/** Phone app: an update on its way, on top of every page. Nothing shows without one. */
@Component({
  selector: 'app-update-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './update-strip.html',
  styleUrl: './update-strip.scss',
})
export class UpdateStrip {
  readonly i18n = inject(I18n);
  readonly update = inject(AppUpdate);
  readonly percent = computed(() =>
    this.i18n.formatNumber((this.update.progress() ?? 0) / 100, { style: 'percent' }),
  );
}
