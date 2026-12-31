import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Openings } from '../../core/openings';
import { Db } from '../../data/db';
import { localPageLine, pageLineBag } from '../../data/page-line';
import type { FuelGrade } from '../../domain/models';
import type { PageLineEnergy, PageLineId, PageLineLens } from '../../domain/page-line';
import type { MsgKey } from '../../i18n/en';
import { I18n } from '../../i18n/i18n';

@Component({
  selector: 'app-page-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (text() || fallback(); as line) {
    <p class="line">{{ line }}</p>
  }`,
  styles: `
    :host {
      display: block;
    }

    .line {
      margin: 0;
      max-inline-size: 28rem;
      color: var(--muted);
      font-size: 0.92rem;
      font-weight: 500;
      line-height: 1.4;
    }
  `,
})
export class PageLine {
  readonly page = input.required<PageLineId>();
  /** Said while the car has no records to speak about. */
  readonly fallback = input('');
  /** Reports tab spend. Other pages leave these at 0. */
  readonly fuelSpend = input(0);
  readonly maintSpend = input(0);
  readonly totalSpend = input(0);
  /** Charts filter. Null keeps the default scan. Empty string leaves that side open. */
  readonly periodFrom = input<string | null>(null);
  readonly periodTo = input<string | null>(null);
  /** Translated period name. Empty keeps the unfiltered sentence. */
  readonly periodLabel = input('');
  readonly grade = input<FuelGrade | ''>('');
  readonly gradeLabel = input('');
  readonly energy = input<PageLineEnergy>('all');
  /** Maintenance-history type id. Empty means every type. */
  readonly service = input('');

  private readonly db = inject(Db);
  private readonly i18n = inject(I18n);
  private readonly openings = inject(Openings);
  /** Counted once for each time the page is shown: a computed runs again only when that changes. */
  private readonly visit = computed(() => this.openings.visit(this.page()));
  readonly text = computed((): string | null => {
    const page = this.page();
    // Also what makes an app left open overnight count its days from the new date.
    const turn = this.openings.count();
    const lang = this.i18n.language();
    const periodFrom = this.periodFrom();
    const periodTo = this.periodTo();
    const periodLabel = this.periodLabel();
    const grade = this.grade();
    const gradeLabel = this.gradeLabel();
    const energy = this.energy();
    const service = this.service();
    const bag = pageLineBag(this.db, (key, params) => this.i18n.t(key as MsgKey, params), {
      fuel: this.fuelSpend(),
      maintenance: this.maintSpend(),
      total: this.totalSpend(),
    });
    const lens: PageLineLens = {};
    if (periodLabel) lens.period = periodLabel;
    if (grade) {
      lens.grade = grade;
      if (gradeLabel) lens.gradeLabel = gradeLabel;
    }
    if (energy !== 'all') lens.energy = energy;
    if (service) lens.service = service;
    if (periodFrom != null || periodTo != null) {
      bag.chartsFrom = periodFrom ?? '';
      bag.chartsTo = periodTo ?? '';
      lens.from = periodFrom ?? '';
      lens.to = periodTo ?? '';
    }
    if (
      lens.period ||
      lens.grade ||
      lens.energy ||
      lens.service ||
      lens.from != null ||
      lens.to != null
    ) {
      bag.lens = lens;
    }
    return localPageLine(page, bag, (key, params) => this.i18n.t(key, params), lang, turn, this.visit());
  });
}
