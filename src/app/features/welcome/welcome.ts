import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { APP_VERSION, RELEASES_URL } from '../../core/config';
import { isNative } from '../../core/platform';
import { Db } from '../../data/db';
import { buildSampleDataset } from '../../domain/sample-data';
import { I18n } from '../../i18n/i18n';
import type { MsgKey } from '../../i18n/en';
import { WhatsNew } from '../../pwa/whats-new';

/** The example month on the receipt. The page labels it as an example. */
const EXAMPLE_KM = 640;
const EXAMPLE_LINES: readonly { key: MsgKey; amount: number }[] = [
  { key: 'welcome.receipt.fuel', amount: 1392 },
  { key: 'welcome.receipt.service', amount: 850 },
  { key: 'welcome.receipt.wash', amount: 126 },
];

@Component({
  selector: 'app-welcome',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  templateUrl: './welcome.html',
  styleUrl: './welcome.scss',
})
export class WelcomePage {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly whatsNew = inject(WhatsNew);
  private readonly router = inject(Router);

  /** The phone app leaves the screenshots out to stay small. */
  readonly native = isNative();
  readonly version = APP_VERSION;
  readonly releasesUrl = RELEASES_URL;
  readonly lines = EXAMPLE_LINES;
  readonly total = EXAMPLE_LINES.reduce((sum, line) => sum + line.amount, 0);
  readonly perKm = this.total / EXAMPLE_KM;
  readonly points = ['pump', 'service', 'papers', 'private'] as const;

  readonly hasCar = computed(() => !!this.db.car());
  readonly screenshot = computed(() => `screenshots/welcome-${this.i18n.language()}.webp`);

  money(value: number): string {
    return this.i18n.formatNumber(value, { style: 'currency', currency: 'EGP' });
  }

  /** The other language, written in that language so its readers can find it. */
  async switchLanguage(): Promise<void> {
    await this.i18n.setLanguage(this.i18n.language() === 'ar' ? 'en' : 'ar');
  }

  async trySample(): Promise<void> {
    await this.db.installSampleData(buildSampleDataset());
    await this.router.navigateByUrl('/');
  }
}
