import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Db } from '../../../../data/db';
import { todayDateOnly } from '../../../../domain/dues';
import { occasionOn } from '../../../../domain/occasions';
import { systemPartById } from '../../../../domain/part-catalog';
import { partDefinitionLabel } from '../../../../domain/part-name';
import { SEASON_PARTS, seasonNow } from '../../../../domain/season-list';
import { buildVehicleFacts } from '../../../../domain/vehicle-facts';
import type { MsgKey } from '../../../../i18n/en';
import { I18n } from '../../../../i18n/i18n';

/** Twice a year: the few parts the season is hard on, each with its own last date. */
@Component({
  selector: 'app-season-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (list(); as season) {
      <section class="occasion" id="season-card" [attr.aria-label]="i18n.t(title())">
        <header class="occasion__head">
          <h2 class="occasion__title">{{ i18n.t(title()) }}</h2>
          <button type="button" class="occasion__hide" (click)="done(season.id)">
            {{ i18n.t('season.done') }}
          </button>
        </header>
        <p class="occasion__note">{{ i18n.t('season.hint') }}</p>
        <ul class="occasion__rows">
          @for (part of parts(); track part.id) {
            <li>
              <a class="occasion__row" routerLink="/maintenance" [queryParams]="{ partId: part.id }">
                <span>{{ part.name }}</span>
                <strong [class.occasion__none]="!part.date">
                  {{
                    part.date
                      ? i18n.formatDate(part.date, { month: 'long', year: 'numeric' })
                      : i18n.t('season.none')
                  }}
                </strong>
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styleUrl: '../occasion-card.scss',
})
export class SeasonCard {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);

  readonly list = computed(() => {
    const settings = this.db.settings();
    return this.db.car() && !settings.sampleMode && occasionOn(settings, 'season')
      ? seasonNow(todayDateOnly(), settings.seasonDone)
      : null;
  });

  readonly title = computed((): MsgKey => `season.${this.list()?.season ?? 'summer'}`);

  readonly parts = computed(() => {
    const list = this.list();
    if (!list) {
      return [];
    }
    const items = buildVehicleFacts(this.db)?.healthItems ?? [];
    return SEASON_PARTS[list.season].flatMap((id) => {
      const part = systemPartById(id);
      return part
        ? [
            {
              id,
              name: partDefinitionLabel(part, (key) => this.i18n.t(key as MsgKey)),
              date: items.find((item) => item.partDefinitionId === id)?.lastServiceDate,
            },
          ]
        : [];
    });
  });

  async done(id: string): Promise<void> {
    await this.db.updateSettings({ seasonDone: id });
  }
}
