import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Db } from '../../data/db';
import { OCCASION_PARTS, occasionOn, type OccasionPart } from '../../domain/occasions';
import type { MsgKey } from '../../i18n/en';
import { I18n } from '../../i18n/i18n';

const HINTS: Partial<Record<OccasionPart, MsgKey>> = {
  feast: 'occasions.feastHint',
  season: 'occasions.seasonHint',
};

/** One switch for each thing the app does on occasions. */
@Component({
  selector: 'app-occasion-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (part of parts; track part) {
      <label class="line">
        <span class="line__text">
          <strong>{{ i18n.t(label(part)) }}</strong>
          @if (hints[part]; as hint) {
            <span>{{ i18n.t(hint) }}</span>
          }
        </span>
        <span class="switch">
          <input
            type="checkbox"
            class="switch__input"
            role="switch"
            [id]="'occasion-' + part"
            [checked]="on(part)"
            [attr.aria-checked]="on(part)"
            (change)="toggle(part)"
          />
          <span class="switch__track" aria-hidden="true"></span>
        </span>
      </label>
    }
    <p class="line line--hint">{{ i18n.t('occasions.about') }}</p>
  `,
  styleUrl: './settings.scss',
  styles: `
    :host {
      display: block;
      padding-block: var(--space-2);
    }
    .line__text {
      gap: 0.15rem;
    }
    .line__text span {
      color: var(--muted);
      font-size: 0.85rem;
    }
  `,
})
export class OccasionSettings {
  readonly i18n = inject(I18n);
  private readonly db = inject(Db);

  readonly parts = OCCASION_PARTS;
  readonly hints = HINTS;

  label(part: OccasionPart): MsgKey {
    return `occasions.${part}`;
  }

  on(part: OccasionPart): boolean {
    return occasionOn(this.db.settings(), part);
  }

  async toggle(part: OccasionPart): Promise<void> {
    const off = this.db.settings().occasionsOff ?? [];
    await this.db.updateSettings({
      occasionsOff: this.on(part) ? [...off, part] : off.filter((p) => p !== part),
    });
  }
}
