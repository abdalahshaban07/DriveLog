import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { shareText } from '../../../../core/share-text';
import { Db } from '../../../../data/db';
import { todayDateOnly } from '../../../../domain/dues';
import { occasionOn } from '../../../../domain/occasions';
import { buildYearShare, yearToTell } from '../../../../domain/year-share';
import { I18n } from '../../../../i18n/i18n';

/** In the first days of January: what the car cost in the year that just ended. */
@Component({
  selector: 'app-year-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './year-card.html',
  styleUrl: '../occasion-card.scss',
})
export class YearCard {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);

  readonly note = signal('');

  readonly share = computed(() => {
    const settings = this.db.settings();
    const year = yearToTell(todayDateOnly());
    if (
      year == null ||
      settings.yearDone === year ||
      settings.sampleMode ||
      !occasionOn(settings, 'year')
    ) {
      return null;
    }
    return buildYearShare(
      {
        fills: this.db.fillUps(),
        maintenance: this.db.maintenance(),
        breakdowns: this.db.breakdowns(),
        other: this.db.otherExpenses(),
      },
      year,
    );
  });

  readonly title = computed(() => {
    const share = this.share();
    return share ? this.i18n.t('year.title', { year: this.year(share.year) }) : '';
  });

  readonly facts = computed((): { label: string; value: string }[] => {
    const share = this.share();
    if (!share) {
      return [];
    }
    const { dearest, km } = share;
    return [
      ...(share.fillCount
        ? [{ label: this.i18n.t('year.fills'), value: this.i18n.formatNumber(share.fillCount) }]
        : []),
      ...(km != null
        ? [
            {
              label: this.i18n.t('year.km'),
              value: this.i18n.formatUnit(Math.round(km), 'common.km'),
            },
          ]
        : []),
      ...(dearest
        ? [
            {
              label: this.i18n.t('year.dearest'),
              value: `${this.i18n.formatDate(`${dearest.prefix}-01`, { month: 'long' })} (${this.money(dearest.total)})`,
            },
          ]
        : []),
    ];
  });

  readonly versus = computed((): string | null => {
    const share = this.share();
    if (!share?.before) {
      return null;
    }
    const pct = Math.round(((share.total - share.before) / share.before) * 100);
    const year = this.year(share.year - 1);
    if (Math.abs(pct) < 3) {
      return this.i18n.t('year.same', { year });
    }
    return this.i18n.t(pct > 0 ? 'year.more' : 'year.less', { year, pct: Math.abs(pct) });
  });

  money(value: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, 0);
  }

  async send(): Promise<void> {
    const share = this.share();
    if (!share) {
      return;
    }
    const versus = this.versus();
    const result = await shareText(
      [
        this.title(),
        `${this.i18n.t('year.spent')}: ${this.money(share.total)}${versus ? ` (${versus})` : ''}`,
        ...this.facts().map((fact) => `${fact.label}: ${fact.value}`),
      ].join('\n'),
    );
    this.note.set(
      result === 'copied'
        ? this.i18n.t('home.shareMonthCopied')
        : result === 'failed'
          ? this.i18n.t('home.shareMonthFailed')
          : '',
    );
  }

  async hide(): Promise<void> {
    const share = this.share();
    if (share) {
      await this.db.updateSettings({ yearDone: share.year });
    }
  }

  private year(year: number): string {
    return this.i18n.formatDate(`${year}-01-01`, { year: 'numeric' });
  }
}
